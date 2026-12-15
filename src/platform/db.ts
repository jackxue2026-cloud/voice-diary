import { File, Paths } from 'expo-file-system';
import * as SQLite from 'expo-sqlite';
import type { SqlDriver, SqlValue } from '../core/sql';
import { migrate, NewerSchemaError } from '../core/sql';

const DB_NAME = 'diary.db';

function driverFor(db: SQLite.SQLiteDatabase): SqlDriver {
  let depth = 0;
  return {
    exec: (sql) => db.execSync(sql),
    run: (sql, params: SqlValue[] = []) => {
      db.runSync(sql, params);
    },
    all: (sql, params: SqlValue[] = []) => db.getAllSync(sql, params) as any[],
    get: (sql, params: SqlValue[] = []) => (db.getFirstSync(sql, params) as any) ?? null,
    transaction(fn) {
      if (depth > 0) return fn();
      depth++;
      db.execSync('BEGIN IMMEDIATE');
      try {
        fn();
        db.execSync('COMMIT');
      } catch (e) {
        db.execSync('ROLLBACK');
        throw e;
      } finally {
        depth--;
      }
    },
  };
}

export interface OpenResult {
  db: SqlDriver;
  /** True if the database was unreadable and a fresh one was created (caller must rebuild from sidecars). */
  recreated: boolean;
}

/**
 * Open (and migrate) the index database. The database is only an index: the audio files and their
 * JSON sidecars are the source of truth. If it can't be opened or fails its integrity check, the
 * damaged file is set aside (not deleted) and a fresh database is created.
 */
export function openDiaryDb(): OpenResult {
  let raw: SQLite.SQLiteDatabase | null = null;
  try {
    raw = SQLite.openDatabaseSync(DB_NAME);
    raw.execSync('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;');
    const ok = raw.getFirstSync<{ quick_check: string }>('PRAGMA quick_check');
    if (ok && Object.values(ok)[0] !== 'ok') throw new Error('integrity check failed');
    const db = driverFor(raw);
    migrate(db);
    return { db, recreated: false };
  } catch (e) {
    if (e instanceof NewerSchemaError) throw e;
    try {
      raw?.closeSync();
    } catch {}
    setAsideDamaged();
    const fresh = SQLite.openDatabaseSync(DB_NAME);
    fresh.execSync('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
    const db = driverFor(fresh);
    migrate(db);
    return { db, recreated: true };
  }
}

function setAsideDamaged() {
  const dir = SQLite.defaultDatabaseDirectory as string;
  const stamp = Date.now();
  for (const suffix of ['', '-wal', '-shm']) {
    const f = new File(dir, DB_NAME + suffix);
    if (f.exists) {
      try {
        f.move(new File(Paths.document, `damaged-${stamp}-${DB_NAME}${suffix}`));
      } catch {
        f.delete();
      }
    }
  }
}
