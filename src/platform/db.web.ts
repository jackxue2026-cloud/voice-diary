// Web preview only (design review in a browser). Not used by the iOS/Android app.
import initSqlJs from 'sql.js/dist/sql-asm.js';
import { addDays, dayKeyAt } from '../core/dates';
import type { Mood } from '../core/model';
import { Repo } from '../core/repo';
import { migrate, type SqlDriver, type SqlValue } from '../core/sql';

export async function openDiaryDb(): Promise<{ db: SqlDriver; recreated: boolean }> {
  const SQL = await initSqlJs();
  const raw = new SQL.Database();
  let depth = 0;
  const db: SqlDriver = {
    exec: (sql) => raw.exec(sql),
    run: (sql, p: SqlValue[] = []) => raw.run(sql, p as any),
    all: (sql, p: SqlValue[] = []) => {
      const st = raw.prepare(sql);
      st.bind(p as any);
      const out: any[] = [];
      while (st.step()) out.push(st.getAsObject());
      st.free();
      return out;
    },
    get: (sql, p: SqlValue[] = []) => (db.all(sql, p)[0] as any) ?? null,
    transaction(fn) {
      if (depth) return fn();
      depth++;
      raw.exec('BEGIN');
      try {
        fn();
        raw.exec('COMMIT');
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      } finally {
        depth--;
      }
    },
  };
  migrate(db);
  const params = new URLSearchParams(globalThis.location?.search ?? '');
  if (params.get('lang')) db.run(`INSERT INTO settings VALUES ('language', ?)`, [params.get('lang')!]);
  if (params.get('empty') !== '1') seed(new Repo(db), params.get('today') === '1', Number(params.get('clips') ?? 0));
  return { db, recreated: false };
}

function seed(repo: Repo, includeToday: boolean, clipsToday = 0) {
  let x = 42;
  const rnd = () => ((x = (x * 1103515245 + 12345) >>> 0) / 2 ** 32);
  const places = ['大安区, 台北市', '信义区, 台北市', '涩谷区, 东京都', '鼓浪屿, 厦门市', 'Brooklyn, New York', '大安区, 台北市'];
  const words = ['晴朗', '加班', '想家', '散步', '下雨', '', '', '', ''];
  const today = dayKeyAt(new Date());
  let d = '2025-01-01';
  let i = 0;
  while (d < today || ((includeToday || clipsToday > 0) && d === today)) {
    const k = d === today ? clipsToday : rnd() < 0.72 || d.endsWith('-12-15') ? 1 + (rnd() < 0.14 ? 1 : 0) + (rnd() < 0.06 ? 1 : 0) : 0;
    const mood = rnd() < 0.15 ? null : ((1 + Math.floor(rnd() * rnd() * 5 + rnd() * 2)) as Mood);
    for (let j = 0; j < k; j++) {
      const id = `seed${String(i++).padStart(6, '0')}`;
      repo.addAsMain({
        id,
        day: d,
        createdAt: Date.parse(`${d}T${String([0, 5, 13][j] + (k === 1 ? 13 : 0)).padStart(2, '0')}:${String(10 + Math.floor(rnd() * 40))}:00Z`),
        timeZone: 'Asia/Taipei',
        utcOffset: d.startsWith('2025-04') ? 540 : 480,
        durationMs: Math.floor(30000 + rnd() * 240000),
        bytes: 500000,
        segments: [`seed/${id}.m4a`],
        mood: mood && mood > 5 ? 5 : mood,
        moodWord: words[Math.floor(rnd() * words.length)] || null,
        place: rnd() < 0.6 ? { name: places[Math.floor(rnd() * places.length)], lat: 25.03, lon: 121.54 } : null,
      });
    }
    d = addDays(d, 1);
  }
}
