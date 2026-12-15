// Web preview only.
import type { DiaryFS } from '../core/library';
export function expoDiaryFS(): DiaryFS {
  const text = new Map<string, string>();
  return {
    exists: () => true,
    size: () => 500000,
    source: () => ({ size: 0, read: async () => new Uint8Array() }),
    readText: async (r) => text.get(r) ?? '{}',
    writeText: async (r, t) => void text.set(r, t),
    create: () => ({ write: async () => {}, close: () => {} }),
    move: () => {},
    remove: () => {},
    listFiles: () => [],
    freeBytes: () => 20 * 1024 ** 3,
  };
}
