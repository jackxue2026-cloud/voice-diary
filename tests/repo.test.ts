import { describe, expect, it } from 'vitest';
import { RETENTION_MS, type Recording } from '../src/core/model';
import { Repo } from '../src/core/repo';
import { migrate, MIGRATIONS, NewerSchemaError } from '../src/core/sql';
import { nodeDriver } from './helpers/nodeDriver';

let seq = 0;
export function rec(day: string, extra: Partial<Recording> = {}): Omit<Recording, 'role' | 'removedAt' | 'updatedAt' | 'peaks'> & { peaks?: string | null } {
  const id = `rec${String(++seq).padStart(6, '0')}`;
  return {
    id,
    day,
    createdAt: Date.parse(`${day}T12:00:00Z`),
    timeZone: 'Asia/Taipei',
    utcOffset: 480,
    durationMs: 60000,
    bytes: 1000,
    segments: [`x/${id}.m4a`],
    mood: null,
    moodWord: null,
    place: null,
    ...extra,
  };
}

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

describe('one recording per day, nothing lost', () => {
  it('re-recording keeps the previous take recoverable', () => {
    const { repo } = setup();
    const a = rec('2026-12-15');
    const b = rec('2026-12-15');
    repo.addAsMain(a);
    const changed = repo.addAsMain(b);
    expect(changed.map((r) => [r.id, r.role])).toEqual([
      [a.id, 'replaced'],
      [b.id, 'main'],
    ]);
    expect(repo.main('2026-12-15')!.id).toBe(b.id);
    expect(repo.trash().map((r) => r.id)).toEqual([a.id]);
  });

  it('discarding a new take brings the old one back', () => {
    const { repo } = setup();
    const a = rec('2026-12-15');
    const b = rec('2026-12-15');
    repo.addAsMain(a);
    repo.addAsMain(b);
    repo.discardTake(b.id);
    expect(repo.main('2026-12-15')!.id).toBe(a.id);
    expect(repo.get(b.id)!.role).toBe('deleted');
  });

  it('restoring a replaced take swaps it back and keeps the other as alternate', () => {
    const { repo } = setup();
    const a = rec('2026-12-15');
    const b = rec('2026-12-15');
    repo.addAsMain(a);
    repo.addAsMain(b);
    repo.restore(a.id);
    expect(repo.main('2026-12-15')!.id).toBe(a.id);
    expect(repo.get(b.id)!.role).toBe('alt');
    expect(repo.dayVersions('2026-12-15').map((r) => r.id)).toEqual([a.id, b.id]);
  });

  it('deleting the main promotes a kept alternate', () => {
    const { repo } = setup();
    const a = rec('2026-12-15');
    const b = rec('2026-12-15');
    repo.addAsMain(a);
    repo.addAsMain(b);
    repo.restore(a.id); // a main, b alt
    repo.remove(a.id);
    expect(repo.main('2026-12-15')!.id).toBe(b.id);
  });

  it('database enforces at most one main per day', () => {
    const { db, repo } = setup();
    repo.addAsMain(rec('2026-12-15'));
    expect(() =>
      db.run(
        `INSERT INTO recordings (id, day, role, created_at, time_zone, utc_offset, duration_ms, bytes, segments, updated_at)
         VALUES ('zzzzzz','2026-12-15','main',0,'UTC',0,0,0,'[]',0)`,
      ),
    ).toThrow();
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

describe('merge from elsewhere', () => {
  it('never overwrites and keeps conflicting days as alternates', () => {
    const { repo } = setup();
    const local = rec('2026-12-15');
    repo.addAsMain(local);
    const incoming = { ...rec('2026-12-15'), peaks: null, role: 'main' as const, removedAt: null, updatedAt: 0 };
    expect(repo.merge(incoming)).toBe('added-as-alt');
    expect(repo.merge(incoming)).toBe('skipped');
    expect(repo.main('2026-12-15')!.id).toBe(local.id);
    expect(repo.get(incoming.id)!.role).toBe('alt');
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
