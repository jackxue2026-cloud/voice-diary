import { DatabaseSync } from 'node:sqlite';
import type { SqlDriver, SqlValue } from '../../src/core/sql';

export function nodeDriver(path = ':memory:'): SqlDriver & { close(): void } {
  const db = new DatabaseSync(path);
  let depth = 0;
  return {
    exec: (sql) => db.exec(sql),
    run: (sql, params: SqlValue[] = []) => {
      db.prepare(sql).run(...params);
    },
    all: (sql, params: SqlValue[] = []) => db.prepare(sql).all(...params) as any[],
    get: (sql, params: SqlValue[] = []) => (db.prepare(sql).get(...params) as any) ?? null,
    transaction(fn) {
      if (depth > 0) return fn();
      depth++;
      db.exec('BEGIN');
      try {
        fn();
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      } finally {
        depth--;
      }
    },
    close: () => db.close(),
  };
}
