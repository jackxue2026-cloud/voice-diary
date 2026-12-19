import { describe, expect, it } from 'vitest';
import { MAX_PER_DAY, RETENTION_MS } from '../src/core/model';
import { rec } from './helpers/rec';
import { Repo } from '../src/core/repo';
import { migrate, MIGRATIONS, NewerSchemaError } from '../src/core/sql';
import { nodeDriver } from './helpers/nodeDriver';

function setup(now = { t: Date.parse('2026-12-15T00:00:00Z') }) {
  const db = nodeDriver();
  migrate(db);
  return { db, repo: new Repo(db, () => now.t), now };
}

describe('migrations', () => {
  it('are idempotent and record the version', () => {
    const db = nodeDriver();
    migrate(db);
    migrate(db);
    expect(db.get<{ user_version: number }>('PRAGMA user_version')!.user_version).toBe(MIGRATIONS.length);
  });
  it('refuse to open a database from a newer app', () => {
    const db = nodeDriver();
    db.exec(`PRAGMA user_version = ${MIGRATIONS.length + 5}`);
    expect(() => migrate(db)).toThrow(NewerSchemaError);
  });
});

describe('up to three recordings a day, nothing lost', () => {
  it('a day keeps up to three recordings in the order they were made', () => {
    const { repo, now } = setup();
    const ids = [0, 1, 2].map(() => {
      const r = rec('2026-12-15', { createdAt: (now.t += 1000) });
      repo.addAsMain(r);
      return r.id;
    });
    expect(repo.mains('2026-12-15').map((r) => r.id)).toEqual(ids);
    expect(repo.mainCount('2026-12-15')).toBe(MAX_PER_DAY);
    expect(repo.main('2026-12-15')!.id).toBe(ids[0]);
    const s = repo.summaries('2026-12-15', '2026-12-15')[0];
    expect([s.count, s.durationMs]).toEqual([3, 180000]);
    expect(repo.stats()).toMatchObject({ count: 3, days: 1 });
    expect(repo.years()).toEqual([{ year: 2026, count: 1 }]);
  });

  it('a fourth one (which the app does not offer) is kept as an alternate, never dropped', () => {
    const { repo } = setup();
    for (let i = 0; i < 3; i++) repo.addAsMain(rec('2026-12-15'));
    const extra = rec('2026-12-15');
    expect(repo.addAsMain(extra)[0].role).toBe('alt');
    expect(repo.mainCount('2026-12-15')).toBe(3);
  });

  it('discarding a new take moves only that one to Recently deleted', () => {
    const { repo } = setup();
    const a = rec('2026-12-15');
    const b = rec('2026-12-15');
    repo.addAsMain(a);
    repo.addAsMain(b);
    repo.discardTake(b.id);
    expect(repo.mains('2026-12-15').map((r) => r.id)).toEqual([a.id]);
    expect(repo.get(b.id)!.role).toBe('deleted');
  });

  it('restoring rejoins the day when there is room, otherwise keeps it as an alternate', () => {
    const { repo } = setup();
    const a = rec('2026-12-15');
    repo.addAsMain(a);
    repo.remove(a.id);
    repo.restore(a.id);
    expect(repo.get(a.id)!.role).toBe('main');
    repo.remove(a.id);
    for (let i = 0; i < 3; i++) repo.addAsMain(rec('2026-12-15'));
    repo.restore(a.id);
    expect(repo.get(a.id)!.role).toBe('alt');
  });

  it('deleting one of a full day lets a kept alternate fill the slot', () => {
    const { repo } = setup();
    const full = [0, 1, 2].map(() => rec('2026-12-15'));
    full.forEach((r) => repo.addAsMain(r));
    const extra = rec('2026-12-15');
    repo.addAsMain(extra); // alt
    repo.remove(full[1].id);
    expect(repo.get(extra.id)!.role).toBe('main');
    expect(repo.mainCount('2026-12-15')).toBe(3);
  });

  it('making an alternate part of a full day swaps it with the newest one', () => {
    const { repo, now } = setup();
    const full = [0, 1, 2].map(() => rec('2026-12-15', { createdAt: (now.t += 1000) }));
    full.forEach((r) => repo.addAsMain(r));
    const extra = rec('2026-12-15', { createdAt: (now.t += 1000) });
    repo.addAsMain(extra);
    repo.makeMain(extra.id);
    expect(repo.get(extra.id)!.role).toBe('main');
    expect(repo.get(full[2].id)!.role).toBe('alt');
  });

  it('a database from the one-per-day version upgrades and accepts more', () => {
    const { db, repo } = setup();
    repo.addAsMain(rec('2026-12-15'));
    db.run(
      `INSERT INTO recordings (id, day, role, created_at, time_zone, utc_offset, duration_ms, bytes, segments, updated_at)
       VALUES ('zzzzzz','2026-12-15','main',0,'UTC',0,0,0,'[]',0)`,
    );
    expect(repo.mainCount('2026-12-15')).toBe(2);
  });

  it('trash expires after 30 days, not before', () => {
    const { repo, now } = setup();
    const a = rec('2026-12-01');
    repo.addAsMain(a);
    repo.remove(a.id);
    now.t += RETENTION_MS - 1000;
    expect(repo.purgeExpired()).toHaveLength(0);
    now.t += 2000;
    expect(repo.purgeExpired().map((r) => r.id)).toEqual([a.id]);
    expect(repo.get(a.id)).toBeNull();
  });

  it('a failed write inside a transaction changes nothing', () => {
    const { db, repo } = setup();
    const a = rec('2026-12-15');
    repo.addAsMain(a);
    expect(() =>
      db.transaction(() => {
        db.run(`UPDATE recordings SET role='replaced' WHERE id=?`, [a.id]);
        throw new Error('crash');
      }),
    ).toThrow();
    expect(repo.main('2026-12-15')!.id).toBe(a.id);
  });
});

describe('mood belongs to the day', () => {
  it('is set once for the whole day, and later recordings join it', () => {
    const { repo, now } = setup();
    const a = rec('2026-12-15');
    const b = rec('2026-12-15');
    repo.addAsMain(a);
    repo.addAsMain(b);
    now.t += 1000;
    repo.setDayMood('2026-12-15', 4, '晴朗');
    expect(repo.mains('2026-12-15').map((r) => [r.mood, r.moodWord])).toEqual([
      [4, '晴朗'],
      [4, '晴朗'],
    ]);
    const c = rec('2026-12-15');
    repo.addAsMain(c);
    expect(repo.get(c.id)).toMatchObject({ mood: 4, moodWord: '晴朗' });
    expect(repo.dayMood('2026-12-15')).toEqual({ mood: 4, word: '晴朗' });
  });

  it('older days where recordings disagree keep their data; the latest choice is the day mood', () => {
    const { repo, now } = setup();
    const a = rec('2026-12-14', { mood: 1 });
    const b = rec('2026-12-14', { mood: 5 });
    repo.addAsMain(a);
    now.t += 1000;
    repo.addAsMain(b);
    expect(repo.get(a.id)!.mood).toBe(1);
    expect(repo.dayMood('2026-12-14').mood).toBe(5);
    expect(repo.summaries('2026-12-14', '2026-12-14')[0].mood).toBe(5);
  });
});

describe('merge from elsewhere', () => {
  it('never overwrites: joins the day if there is room, otherwise kept as an alternate', () => {
    const { repo } = setup();
    const local = rec('2026-12-15');
    repo.addAsMain(local);
    const incoming = { ...rec('2026-12-15'), peaks: null, role: 'main' as const, removedAt: null, updatedAt: 0 };
    expect(repo.merge(incoming)).toBe('added');
    expect(repo.merge(incoming)).toBe('skipped');
    repo.addAsMain(rec('2026-12-15'));
    const late = { ...rec('2026-12-15'), peaks: null, role: 'main' as const, removedAt: null, updatedAt: 0 };
    expect(repo.merge(late)).toBe('added-as-alt');
    expect(repo.main('2026-12-15')!.id).toBe(local.id);
  });
});

describe('browsing thousands of days', () => {
  it('summaries, years and search stay correct and fast', () => {
    const { repo } = setup();
    const start = Date.parse('2016-01-01T00:00:00Z');
    const t0 = performance.now();
    for (let i = 0; i < 3650; i++) {
      const d = new Date(start + i * 86400000).toISOString().slice(0, 10);
      repo.addAsMain(rec(d, { mood: ((i % 5) + 1) as 1, place: i % 3 ? { name: i % 2 ? 'Taipei' : 'Tokyo', lat: 1, lon: 2 } : null }));
    }
    const insertMs = performance.now() - t0;
    const t1 = performance.now();
    const dec = repo.summaries('2025-11-01', '2025-11-30');
    const years = repo.years();
    const tokyo = repo.search({ place: 'Tokyo' });
    const queryMs = performance.now() - t1;
    expect(dec).toHaveLength(30);
    expect(years[0].year).toBe(2025);
    expect(years.reduce((n, y) => n + y.count, 0)).toBe(3650);
    expect(tokyo.length).toBeGreaterThan(100);
    expect(repo.stats().count).toBe(3650);
    expect(queryMs).toBeLessThan(200);
    expect(insertMs).toBeLessThan(10000);
  });
});
