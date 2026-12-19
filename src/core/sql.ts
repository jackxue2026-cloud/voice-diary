/** The tiny synchronous SQL surface we need. Implemented by expo-sqlite on device and node:sqlite in tests. */
export type SqlValue = string | number | null;

export interface SqlDriver {
  exec(sql: string): void;
  run(sql: string, params?: SqlValue[]): void;
  all<T = Record<string, SqlValue>>(sql: string, params?: SqlValue[]): T[];
  get<T = Record<string, SqlValue>>(sql: string, params?: SqlValue[]): T | null;
  transaction(fn: () => void): void;
}

/**
 * Migrations only ever add. Index i upgrades user_version i → i+1.
 * Never edit a shipped migration; append a new one.
 */
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS recordings (
    id          TEXT PRIMARY KEY NOT NULL,
    day         TEXT NOT NULL,
    role        TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    time_zone   TEXT NOT NULL,
    utc_offset  INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL,
    bytes       INTEGER NOT NULL,
    segments    TEXT NOT NULL,
    mood        INTEGER,
    mood_word   TEXT,
    place_name  TEXT,
    lat         REAL,
    lon         REAL,
    removed_at  INTEGER,
    updated_at  INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_recordings_day ON recordings(day);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_one_main_per_day ON recordings(day) WHERE role = 'main';
  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );
  `,
  // v2: waveform outline per recording
  `ALTER TABLE recordings ADD COLUMN peaks TEXT;`,
  // v3: a day can hold up to three recordings (the per-day limit lives in Repo)
  `DROP INDEX IF EXISTS idx_one_main_per_day;
   CREATE INDEX IF NOT EXISTS idx_recordings_day_role ON recordings(day, role);`,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

export class NewerSchemaError extends Error {
  constructor(readonly found: number) {
    super(`Database schema ${found} is newer than this app (${SCHEMA_VERSION}).`);
  }
}

export function migrate(db: SqlDriver) {
  const row = db.get<{ user_version: number }>('PRAGMA user_version');
  const current = Number(row?.user_version ?? 0);
  // An older app must never touch data written by a newer one.
  if (current > SCHEMA_VERSION) throw new NewerSchemaError(current);
  for (let v = current; v < SCHEMA_VERSION; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}
