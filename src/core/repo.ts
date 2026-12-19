import type { DayKey } from './dates';
import { MAX_PER_DAY, RETENTION_MS, type Mood, type Place, type Recording, type Role } from './model';
import type { SqlDriver, SqlValue } from './sql';

interface Row {
  id: string;
  day: string;
  role: string;
  created_at: number;
  time_zone: string;
  utc_offset: number;
  duration_ms: number;
  bytes: number;
  segments: string;
  mood: number | null;
  mood_word: string | null;
  place_name: string | null;
  lat: number | null;
  lon: number | null;
  removed_at: number | null;
  updated_at: number;
  peaks: string | null;
}

function fromRow(r: Row): Recording {
  const hasPlace = r.place_name != null || r.lat != null;
  return {
    id: r.id,
    day: r.day,
    role: r.role as Role,
    createdAt: Number(r.created_at),
    timeZone: r.time_zone,
    utcOffset: Number(r.utc_offset),
    durationMs: Number(r.duration_ms),
    bytes: Number(r.bytes),
    segments: JSON.parse(r.segments),
    mood: (r.mood as Mood | null) ?? null,
    moodWord: r.mood_word,
    place: hasPlace ? { name: r.place_name, lat: r.lat, lon: r.lon } : null,
    removedAt: r.removed_at == null ? null : Number(r.removed_at),
    updatedAt: Number(r.updated_at),
    peaks: r.peaks ?? null,
  };
}

function toParams(r: Recording): SqlValue[] {
  return [
    r.id,
    r.day,
    r.role,
    r.createdAt,
    r.timeZone,
    r.utcOffset,
    Math.round(r.durationMs),
    r.bytes,
    JSON.stringify(r.segments),
    r.mood,
    r.moodWord,
    r.place?.name ?? null,
    r.place?.lat ?? null,
    r.place?.lon ?? null,
    r.removedAt,
    r.updatedAt,
    r.peaks ?? null,
  ];
}

const COLS =
  'id, day, role, created_at, time_zone, utc_offset, duration_ms, bytes, segments, mood, mood_word, place_name, lat, lon, removed_at, updated_at, peaks';
const QS = COLS.split(',').map(() => '?').join(', ');

export interface DaySummary {
  day: DayKey;
  /** The most recently chosen mood among the day's recordings. */
  mood: Mood | null;
  durationMs: number;
  hasPlace: boolean;
  count: number;
}

/** Everything that changed, so the caller can rewrite sidecar files for exactly those. */
export type Changed = Recording[];

export class Repo {
  constructor(private db: SqlDriver, private clock: () => number = Date.now) {}

  get(id: string): Recording | null {
    const r = this.db.get<Row>(`SELECT ${COLS} FROM recordings WHERE id = ?`, [id]);
    return r ? fromRow(r) : null;
  }

  main(day: DayKey): Recording | null {
    const r = this.db.get<Row>(`SELECT ${COLS} FROM recordings WHERE day = ? AND role = 'main' ORDER BY created_at LIMIT 1`, [day]);
    return r ? fromRow(r) : null;
  }

  /** The day's recordings, in the order they were made. */
  mains(day: DayKey): Recording[] {
    return this.db.all<Row>(`SELECT ${COLS} FROM recordings WHERE day = ? AND role = 'main' ORDER BY created_at`, [day]).map(fromRow);
  }

  mainCount(day: DayKey): number {
    return Number(this.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM recordings WHERE day = ? AND role = 'main'`, [day])?.n ?? 0);
  }

  /** Kept alternates of a day (e.g. from a restored backup when the day was already full). */
  alts(day: DayKey): Recording[] {
    return this.db.all<Row>(`SELECT ${COLS} FROM recordings WHERE day = ? AND role = 'alt' ORDER BY created_at`, [day]).map(fromRow);
  }

  /** Main first, then kept alternates (oldest first). */
  dayVersions(day: DayKey): Recording[] {
    return this.db
      .all<Row>(
        `SELECT ${COLS} FROM recordings WHERE day = ? AND role IN ('main','alt')
         ORDER BY CASE role WHEN 'main' THEN 0 ELSE 1 END, created_at`,
        [day],
      )
      .map(fromRow);
  }

  /** Replaced takes of a day that can still be swapped back, newest first. */
  replacedTakes(day: DayKey): Recording[] {
    return this.db
      .all<Row>(`SELECT ${COLS} FROM recordings WHERE day = ? AND role = 'replaced' ORDER BY removed_at DESC`, [day])
      .map(fromRow);
  }

  summaries(from: DayKey, to: DayKey): DaySummary[] {
    return this.db
      .all<{ day: string; mood: number | null; duration_ms: number; has_place: number; n: number }>(
        `SELECT r.day AS day, COUNT(*) AS n, SUM(r.duration_ms) AS duration_ms,
                MAX(r.place_name IS NOT NULL OR r.lat IS NOT NULL) AS has_place,
                (SELECT m.mood FROM recordings m WHERE m.day = r.day AND m.role = 'main' AND m.mood IS NOT NULL
                 ORDER BY m.updated_at DESC LIMIT 1) AS mood
         FROM recordings r WHERE r.role = 'main' AND r.day >= ? AND r.day <= ? GROUP BY r.day ORDER BY r.day`,
        [from, to],
      )
      .map((r) => ({ day: r.day, mood: (r.mood as Mood | null) ?? null, durationMs: Number(r.duration_ms), hasPlace: !!r.has_place, count: Number(r.n) }));
  }

  mainsForDays(days: DayKey[]): Recording[] {
    if (!days.length) return [];
    return this.db
      .all<Row>(`SELECT ${COLS} FROM recordings WHERE role = 'main' AND day IN (${days.map(() => '?').join(',')}) ORDER BY day DESC, created_at`, days)
      .map(fromRow);
  }

  /** Nearest earlier/later day that has a recording. */
  adjacentDay(day: DayKey, dir: 1 | -1): DayKey | null {
    const r = this.db.get<{ day: string }>(
      dir > 0
        ? `SELECT day FROM recordings WHERE role = 'main' AND day > ? ORDER BY day ASC LIMIT 1`
        : `SELECT day FROM recordings WHERE role = 'main' AND day < ? ORDER BY day DESC LIMIT 1`,
      [day],
    );
    return r?.day ?? null;
  }

  years(): { year: number; count: number }[] {
    return this.db
      .all<{ y: string; n: number }>(
        `SELECT substr(day, 1, 4) AS y, COUNT(DISTINCT day) AS n FROM recordings WHERE role = 'main' GROUP BY y ORDER BY y DESC`,
      )
      .map((r) => ({ year: Number(r.y), count: Number(r.n) }));
  }

  randomMain(excludeDay?: DayKey): Recording | null {
    const r = this.db.get<Row>(
      `SELECT ${COLS} FROM recordings WHERE role = 'main' AND day != ? ORDER BY RANDOM() LIMIT 1`,
      [excludeDay ?? ''],
    );
    return r ? fromRow(r) : null;
  }

  /** Filter main recordings by mood and/or place text. Newest first. */
  search(opts: { mood?: Mood | null; place?: string | null; limit?: number }): Recording[] {
    const where: string[] = ["role = 'main'"];
    const params: SqlValue[] = [];
    if (opts.mood) {
      where.push('mood = ?');
      params.push(opts.mood);
    }
    if (opts.place) {
      where.push('place_name LIKE ?');
      params.push(`%${opts.place}%`);
    }
    params.push(opts.limit ?? 500);
    return this.db
      .all<Row>(`SELECT ${COLS} FROM recordings WHERE ${where.join(' AND ')} ORDER BY day DESC LIMIT ?`, params)
      .map(fromRow);
  }

  places(): { name: string; count: number }[] {
    return this.db
      .all<{ place_name: string; n: number }>(
        `SELECT place_name, COUNT(*) AS n FROM recordings WHERE role = 'main' AND place_name IS NOT NULL
         GROUP BY place_name ORDER BY n DESC, place_name LIMIT 50`,
      )
      .map((r) => ({ name: r.place_name, count: Number(r.n) }));
  }

  trash(): Recording[] {
    return this.db
      .all<Row>(`SELECT ${COLS} FROM recordings WHERE role IN ('replaced','deleted') ORDER BY removed_at DESC`)
      .map(fromRow);
  }

  all(): Recording[] {
    return this.db.all<Row>(`SELECT ${COLS} FROM recordings ORDER BY day, created_at`).map(fromRow);
  }

  stats() {
    const r = this.db.get<{ n: number; days: number; b: number; d: number; first: string | null }>(
      `SELECT COUNT(*) AS n, COUNT(DISTINCT day) AS days, COALESCE(SUM(bytes),0) AS b, COALESCE(SUM(duration_ms),0) AS d, MIN(day) AS first
       FROM recordings WHERE role = 'main'`,
    );
    const all = this.db.get<{ b: number }>(`SELECT COALESCE(SUM(bytes),0) AS b FROM recordings`);
    return {
      count: Number(r?.n ?? 0),
      days: Number(r?.days ?? 0),
      mainBytes: Number(r?.b ?? 0),
      totalBytes: Number(all?.b ?? 0),
      totalDurationMs: Number(r?.d ?? 0),
      firstDay: r?.first ?? null,
    };
  }

  private insertRaw(r: Recording) {
    this.db.run(`INSERT INTO recordings (${COLS}) VALUES (${QS})`, toParams(r));
  }

  private setRole(id: string, role: Role, removedAt: number | null) {
    this.db.run(`UPDATE recordings SET role = ?, removed_at = ?, updated_at = ? WHERE id = ?`, [role, removedAt, this.clock(), id]);
  }

  /**
   * Save a fresh recording to its day. A day holds up to MAX_PER_DAY; anything beyond that
   * (which the app doesn't offer, but a race could cause) is kept as an alternate, never dropped.
   */
  addAsMain(rec: Omit<Recording, 'role' | 'removedAt' | 'updatedAt' | 'peaks'> & { peaks?: string | null }): Changed {
    const now = this.clock();
    let out: Recording | null = null;
    this.db.transaction(() => {
      const role: Role = this.mainCount(rec.day) < MAX_PER_DAY ? 'main' : 'alt';
      // A new recording joins the day's mood instead of asking again.
      const day = rec.mood == null && rec.moodWord == null ? this.dayMood(rec.day) : { mood: rec.mood, word: rec.moodWord };
      this.insertRaw({ ...rec, mood: day.mood, moodWord: day.word, peaks: rec.peaks ?? null, role, removedAt: null, updatedAt: now });
      out = this.get(rec.id);
    });
    return out ? [out] : [];
  }

  /** Undo a just-made take: it goes to Recently deleted. */
  discardTake(id: string): Changed {
    return this.remove(id);
  }

  /** Move to Recently deleted. If that frees a slot in its day, a kept alternate fills it. */
  remove(id: string): Changed {
    const now = this.clock();
    const changed: Recording[] = [];
    this.db.transaction(() => {
      const rec = this.get(id);
      if (!rec || rec.role === 'deleted') return;
      this.setRole(id, 'deleted', now);
      changed.push(this.get(id)!);
      if (rec.role === 'main') {
        const alt = this.alts(rec.day)[0];
        if (alt) {
          this.setRole(alt.id, 'main', null);
          changed.push(this.get(alt.id)!);
        }
      }
    });
    return changed;
  }

  /**
   * Bring a recording back from Recently deleted (or an old replaced take).
   * It rejoins its day if there's room; otherwise it is kept as an alternate.
   */
  restore(id: string): Changed {
    const changed: Recording[] = [];
    this.db.transaction(() => {
      const rec = this.get(id);
      if (!rec || (rec.role !== 'deleted' && rec.role !== 'replaced')) return;
      this.setRole(id, this.mainCount(rec.day) < MAX_PER_DAY ? 'main' : 'alt', null);
      changed.push(this.get(id)!);
    });
    return changed;
  }

  /** Put a kept alternate into its day. If the day is full, it swaps places with the newest one. */
  makeMain(id: string): Changed {
    const changed: Recording[] = [];
    this.db.transaction(() => {
      const rec = this.get(id);
      if (!rec || rec.role === 'main') return;
      const mains = this.mains(rec.day);
      if (mains.length >= MAX_PER_DAY) {
        const out = mains[mains.length - 1];
        this.setRole(out.id, 'alt', null);
        changed.push(this.get(out.id)!);
      }
      this.setRole(id, 'main', null);
      changed.push(this.get(id)!);
    });
    return changed;
  }

  /**
   * Mood belongs to the day, not to each recording. It is stored on every recording of the day
   * (so backups and sidecars stay self-contained); the most recently set one wins for older data
   * whose recordings disagree.
   */
  dayMood(day: DayKey): { mood: Mood | null; word: string | null } {
    const r = this.db.get<{ mood: number | null; mood_word: string | null }>(
      `SELECT mood, mood_word FROM recordings WHERE day = ? AND role = 'main' AND (mood IS NOT NULL OR mood_word IS NOT NULL)
       ORDER BY updated_at DESC LIMIT 1`,
      [day],
    );
    return { mood: (r?.mood as Mood | null) ?? null, word: r?.mood_word ?? null };
  }

  /** Set the day's mood (and optionally its word) on all of the day's recordings. */
  setDayMood(day: DayKey, mood: Mood | null, word?: string | null): Changed {
    const changed: Recording[] = [];
    this.db.transaction(() => {
      for (const r of this.mains(day)) changed.push(...this.setMood(r.id, mood, word));
    });
    return changed;
  }

  setMood(id: string, mood: Mood | null, word?: string | null): Changed {
    const w = word === undefined ? undefined : word?.trim().slice(0, 40) || null;
    if (w === undefined) this.db.run(`UPDATE recordings SET mood = ?, updated_at = ? WHERE id = ?`, [mood, this.clock(), id]);
    else this.db.run(`UPDATE recordings SET mood = ?, mood_word = ?, updated_at = ? WHERE id = ?`, [mood, w, this.clock(), id]);
    const r = this.get(id);
    return r ? [r] : [];
  }

  setPlace(id: string, place: Place | null): Changed {
    this.db.run(`UPDATE recordings SET place_name = ?, lat = ?, lon = ?, updated_at = ? WHERE id = ?`, [
      place?.name ?? null,
      place?.lat ?? null,
      place?.lon ?? null,
      this.clock(),
      id,
    ]);
    const r = this.get(id);
    return r ? [r] : [];
  }

  /** Permanently forget expired trash. Returns the rows so the caller can delete their files. */
  purgeExpired(): Recording[] {
    const cutoff = this.clock() - RETENTION_MS;
    const expired = this.db
      .all<Row>(`SELECT ${COLS} FROM recordings WHERE role IN ('replaced','deleted') AND removed_at IS NOT NULL AND removed_at < ?`, [cutoff])
      .map(fromRow);
    this.deleteForever(expired.map((r) => r.id));
    return expired;
  }

  deleteForever(ids: string[]) {
    if (!ids.length) return;
    this.db.transaction(() => {
      for (const id of ids) this.db.run(`DELETE FROM recordings WHERE id = ?`, [id]);
    });
  }

  /**
   * Merge a recording that came from somewhere else (backup, sidecar rebuild, crash recovery).
   * - same id already here → skipped (it's the same recording)
   * - it claims "main" but its day is already full → kept as "alt"
   * Never overwrites or drops anything that is already on the device.
   */
  merge(rec: Recording): 'added' | 'added-as-alt' | 'skipped' {
    let result: 'added' | 'added-as-alt' | 'skipped' = 'skipped';
    this.db.transaction(() => {
      if (this.get(rec.id)) return;
      if (rec.role === 'main' && this.mainCount(rec.day) >= MAX_PER_DAY) {
        this.insertRaw({ ...rec, role: 'alt', removedAt: null });
        result = 'added-as-alt';
      } else {
        this.insertRaw(rec);
        result = 'added';
      }
    });
    return result;
  }

  getSetting(key: string): string | null {
    return this.db.get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, [key])?.value ?? null;
  }

  setSetting(key: string, value: string | null) {
    if (value === null) this.db.run(`DELETE FROM settings WHERE key = ?`, [key]);
    else this.db.run(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [key, value]);
  }
}
