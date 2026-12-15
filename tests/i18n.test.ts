import { describe, expect, it } from 'vitest';
import { LANGS, makeFormat, makeT, resolveLang } from '../src/i18n/core';

function keys(o: object, prefix = ''): string[] {
  return Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
}
function vars(s: string) {
  return [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort().join(',');
}

describe('translations', () => {
  const base = LANGS[0].strings;
  const baseKeys = keys(base).sort();
  for (const l of LANGS) {
    it(`${l.code} has every string, non-empty, with the same placeholders`, () => {
      expect(keys(l.strings).sort()).toEqual(baseKeys);
      for (const k of baseKeys) {
        const get = (o: any) => k.split('.').reduce((a, p) => a[p], o) as string;
        const v = get(l.strings);
        expect(v.trim().length, k).toBeGreaterThan(0);
        expect(vars(v), `${l.code}:${k}`).toBe(vars(get(base)));
      }
    });
  }

  it('Traditional Chinese contains no Simplified-only characters in common words', () => {
    const text = JSON.stringify(LANGS[1].strings);
    for (const c of ['录', '设', '删', '这', '个', '说', '时', '间', '开', '关', '据', '档', '没', '为', '张']) {
      expect(text.includes(c), c).toBe(false);
    }
  });

  it('plurals and interpolation', () => {
    const en = makeT('en');
    expect(en('today.onThisDay', { count: 1 })).toBe('1 year ago today');
    expect(en('today.onThisDay', { count: 3 })).toBe('3 years ago today');
    expect(makeT('zh-Hans')('today.onThisDay', { count: 1 })).toBe('1 年前的今天');
    expect(en('missing.key')).toBe('missing.key');
  });
});

describe('language resolution', () => {
  it('maps Chinese variants correctly', () => {
    expect(resolveLang('system', [{ languageCode: 'zh', languageScriptCode: 'Hant', regionCode: 'TW' }])).toBe('zh-Hant');
    expect(resolveLang('system', [{ languageCode: 'zh', regionCode: 'HK', languageTag: 'zh-HK' }])).toBe('zh-Hant');
    expect(resolveLang('system', [{ languageCode: 'zh', languageScriptCode: 'Hans', regionCode: 'TW' }])).toBe('zh-Hans');
    expect(resolveLang('system', [{ languageCode: 'zh', regionCode: 'CN' }])).toBe('zh-Hans');
    expect(resolveLang('system', [{ languageCode: 'ja' }, { languageCode: 'en' }])).toBe('en');
    expect(resolveLang('system', [{ languageCode: 'ko' }])).toBe('en');
    expect(resolveLang('zh-Hant', [{ languageCode: 'en' }])).toBe('zh-Hant');
  });
});

describe('formatting', () => {
  it('dates', () => {
    expect(makeFormat('zh-Hans').dayLong('2026-12-15')).toBe('12月15日 星期二');
    expect(makeFormat('en').dayLong('2026-12-15', true)).toBe('Tuesday, December 15, 2026');
    expect(makeFormat('en').dayShort('2025-01-02')).toBe('Jan 2, 2025');
  });
  it('shows the time where it was recorded, not where you are now', () => {
    const utc = Date.UTC(2026, 11, 15, 12, 40); // 12:40 UTC
    expect(makeFormat('zh-Hans').time(utc, 540)).toBe('21:40'); // Tokyo
    expect(makeFormat('en').time(utc, -300)).toBe('7:40 AM'); // New York
  });
  it('durations and sizes', () => {
    const f = makeFormat('en');
    expect(f.duration(65_000)).toBe('1:05');
    expect(f.duration(3_725_000)).toBe('1:02:05');
    expect(f.bytes(350 * 1024 * 1024)).toBe('350 MB');
  });
});
