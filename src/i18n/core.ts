/**
 * Tiny, dependency-free i18n. Adding a language = add a file in ./locales and one line in LANGS.
 * Plural forms use `_one` / `_other` suffixes (languages without plurals just use `_other`).
 */
import { parseDayKey, type DayKey } from '../core/dates';
import en from './locales/en';
import zhHans, { type Strings } from './locales/zh-Hans';
import zhHant from './locales/zh-Hant';

export type Lang = 'zh-Hans' | 'zh-Hant' | 'en';
export type LangPref = Lang | 'system';

export const LANGS: { code: Lang; native: string; strings: Strings; plural: (n: number) => 'one' | 'other' }[] = [
  { code: 'zh-Hans', native: '简体中文', strings: zhHans, plural: () => 'other' },
  { code: 'zh-Hant', native: '繁體中文', strings: zhHant, plural: () => 'other' },
  { code: 'en', native: 'English', strings: en, plural: (n) => (n === 1 ? 'one' : 'other') },
];

export interface DeviceLocale {
  languageCode: string | null;
  languageScriptCode?: string | null;
  regionCode?: string | null;
  languageTag?: string;
}

/** Pick the best supported language from the device's ordered preferences. */
export function resolveLang(pref: LangPref, device: DeviceLocale[]): Lang {
  if (pref !== 'system') return pref;
  for (const l of device) {
    const code = (l.languageCode ?? '').toLowerCase();
    if (code === 'zh') {
      const script = (l.languageScriptCode ?? '').toLowerCase();
      const tag = (l.languageTag ?? '').toLowerCase();
      const region = (l.regionCode ?? '').toUpperCase();
      if (script === 'hant' || tag.includes('hant')) return 'zh-Hant';
      if (script === 'hans' || tag.includes('hans')) return 'zh-Hans';
      return ['TW', 'HK', 'MO'].includes(region) ? 'zh-Hant' : 'zh-Hans';
    }
    if (code === 'en') return 'en';
  }
  return 'en';
}

type Vars = Record<string, string | number>;

export function makeT(lang: Lang) {
  const def = LANGS.find((l) => l.code === lang) ?? LANGS[2];
  const lookup = (key: string): string | undefined => {
    let cur: unknown = def.strings;
    for (const part of key.split('.')) {
      if (cur && typeof cur === 'object' && part in (cur as object)) cur = (cur as Record<string, unknown>)[part];
      else return undefined;
    }
    return typeof cur === 'string' ? cur : undefined;
  };
  return function t(key: string, vars?: Vars): string {
    let s: string | undefined;
    if (vars && typeof vars.count === 'number') s = lookup(`${key}_${def.plural(vars.count)}`) ?? lookup(`${key}_other`);
    s ??= lookup(key);
    if (s === undefined) return key;
    return vars ? s.replace(/\{\{(\w+)\}\}/g, (_, k) => (k in vars ? String(vars[k]) : `{{${k}}}`)) : s;
  };
}

export type T = ReturnType<typeof makeT>;

const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const EN_MONTHS_SHORT = EN_MONTHS.map((m) => m.slice(0, 3));
const EN_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ZH_WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

function weekdayOf(day: DayKey) {
  const { year, month, day: d } = parseDayKey(day);
  return new Date(Date.UTC(year, month - 1, d)).getUTCDay();
}

/**
 * Deterministic date formatting (no reliance on the JS engine's Intl data,
 * which varies across devices). Covers the formats the app needs.
 */
export function makeFormat(lang: Lang) {
  const zh = lang !== 'en';
  const weekPrefix = lang === 'zh-Hant' ? '星期' : '星期';
  return {
    /** 12月15日 星期二 · Tuesday, December 15 */
    dayLong(day: DayKey, withYear = false) {
      const { year, month, day: d } = parseDayKey(day);
      const w = weekdayOf(day);
      if (zh) return `${withYear ? `${year}年` : ''}${month}月${d}日 ${weekPrefix}${ZH_WEEKDAYS[w]}`;
      return `${EN_WEEKDAYS[w]}, ${EN_MONTHS[month - 1]} ${d}${withYear ? `, ${year}` : ''}`;
    },
    /** 12月15日 · December 15 */
    headline(day: DayKey) {
      const { month, day: d } = parseDayKey(day);
      return zh ? `${month}月${d}日` : `${EN_MONTHS[month - 1]} ${d}`;
    },
    /** 星期二 · Tuesday */
    weekday(day: DayKey) {
      const w = weekdayOf(day);
      return zh ? `${weekPrefix}${ZH_WEEKDAYS[w]}` : EN_WEEKDAYS[w];
    },
    /** 2025年12月15日 · Dec 15, 2025 */
    dayShort(day: DayKey) {
      const { year, month, day: d } = parseDayKey(day);
      return zh ? `${year}年${month}月${d}日` : `${EN_MONTHS_SHORT[month - 1]} ${d}, ${year}`;
    },
    /** 12月15日 · Dec 15 */
    monthDay(day: DayKey) {
      const { month, day: d } = parseDayKey(day);
      return zh ? `${month}月${d}日` : `${EN_MONTHS_SHORT[month - 1]} ${d}`;
    },
    month(year: number, month: number, withYear = true) {
      if (zh) return withYear ? `${year}年${month}月` : `${month}月`;
      return withYear ? `${EN_MONTHS[month - 1]} ${year}` : EN_MONTHS[month - 1];
    },
    monthShort(month: number) {
      return zh ? `${month}月` : EN_MONTHS_SHORT[month - 1];
    },
    year(year: number) {
      return zh ? `${year}年` : String(year);
    },
    weekdayInitials(firstWeekday: 0 | 1) {
      const base = zh ? ZH_WEEKDAYS : ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
      return firstWeekday === 1 ? [...base.slice(1), base[0]] : base;
    },
    /** Wall-clock time where it was recorded, from the stored UTC instant + offset. */
    time(utcMs: number, offsetMinutes: number) {
      const local = new Date(utcMs + offsetMinutes * 60000);
      const h = local.getUTCHours();
      const m = String(local.getUTCMinutes()).padStart(2, '0');
      if (zh) return `${h}:${m}`;
      const h12 = h % 12 === 0 ? 12 : h % 12;
      return `${h12}:${m} ${h < 12 ? 'AM' : 'PM'}`;
    },
    duration(ms: number) {
      const s = Math.max(0, Math.round(ms / 1000));
      const h = Math.floor(s / 3600);
      const m = Math.floor((s % 3600) / 60);
      const sec = String(s % 60).padStart(2, '0');
      return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
    },
    bytes(n: number) {
      if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
      if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
      return `${(n / 1024 ** 3).toFixed(2)} GB`;
    },
  };
}

export type Format = ReturnType<typeof makeFormat>;
