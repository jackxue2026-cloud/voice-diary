import Constants from 'expo-constants';
import { getCalendars, getLocales } from 'expo-localization';
import { AppState } from 'react-native';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { deleteFiles, rebuildFromSidecars, type DiaryFS } from '../core/library';
import { Repo } from '../core/repo';
import { NewerSchemaError } from '../core/sql';
import { makeFormat, makeT, resolveLang, type Format, type Lang, type LangPref, type T } from '../i18n/core';
import { openDiaryDb } from './db';
import { expoDiaryFS } from './expoFS';
import { recoverInflight } from './recorder';

export interface AppCtx {
  repo: Repo;
  fs: DiaryFS;
  t: T;
  fmt: Format;
  lang: Lang;
  langPref: LangPref;
  setLangPref(p: LangPref): void;
  firstWeekday: 0 | 1;
  /** Increments whenever recordings change; screens re-query on change. */
  dataVersion: number;
  changed(): void;
  notice: string | null;
  setNotice(s: string | null): void;
  appVersion: string;
}

const Ctx = createContext<AppCtx | null>(null);

export function useApp() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useApp outside provider');
  return c;
}

type Boot =
  | { state: 'loading' }
  | { state: 'ready'; repo: Repo; fs: DiaryFS; notices: string[] }
  | { state: 'newer' }
  | { state: 'failed'; error: string };

function deviceFirstWeekday(): 0 | 1 {
  try {
    return getCalendars()[0]?.firstWeekday === 2 ? 1 : 0;
  } catch {
    return 0;
  }
}

export function AppProvider({ children, fallback }: { children: ReactNode; fallback: (b: Boot, t: T) => ReactNode }) {
  const [boot, setBoot] = useState<Boot>({ state: 'loading' });
  const [langPref, setLangPrefState] = useState<LangPref>('system');
  const [dataVersion, setDataVersion] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [deviceLocales, setDeviceLocales] = useState(() => getLocales());

  const lang = resolveLang(langPref, deviceLocales);
  const t = useMemo(() => makeT(lang), [lang]);
  const fmt = useMemo(() => makeFormat(lang), [lang]);

  useEffect(() => {
    (async () => {
      try {
        const fs = expoDiaryFS();
        const { db, recreated } = await openDiaryDb();
        const repo = new Repo(db);
        const pref = repo.getSetting('language') as LangPref | null;
        if (pref) setLangPrefState(pref);
        const tt = makeT(resolveLang(pref ?? 'system', getLocales()));
        const notices: string[] = [];
        if (recreated) {
          const r = await rebuildFromSidecars(fs, repo);
          if (r.added + r.addedAsAlt > 0) notices.push(tt('recovery.dbRebuilt'));
        }
        const recovered = await recoverInflight(fs, repo).catch(() => 0);
        if (recovered) notices.push(tt('recovery.recovered', { count: recovered }));
        deleteFiles(fs, repo.purgeExpired());
        setBoot({ state: 'ready', repo, fs, notices });
        if (notices.length) setNotice(notices.join('\n'));
      } catch (e) {
        if (e instanceof NewerSchemaError) setBoot({ state: 'newer' });
        else setBoot({ state: 'failed', error: String(e) });
      }
    })();
  }, []);

  // Pick up system language changes while the app is open.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s: string) => {
      if (s === 'active') setDeviceLocales(getLocales());
    });
    return () => sub.remove();
  }, []);

  const changed = useCallback(() => setDataVersion((v) => v + 1), []);

  const setLangPref = useCallback(
    (p: LangPref) => {
      setLangPrefState(p);
      if (boot.state === 'ready') boot.repo.setSetting('language', p === 'system' ? null : p);
    },
    [boot],
  );

  if (boot.state !== 'ready') return <>{fallback(boot, t)}</>;

  const value: AppCtx = {
    repo: boot.repo,
    fs: boot.fs,
    t,
    fmt,
    lang,
    langPref,
    setLangPref,
    firstWeekday: deviceFirstWeekday(),
    dataVersion,
    changed,
    notice,
    setNotice,
    appVersion: Constants.expoConfig?.version ?? '1.0.0',
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export type { Boot };
