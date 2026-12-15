import { Directory, File, FileMode, Paths } from 'expo-file-system';
import type { DiaryFS } from '../core/library';
import type { ByteSink, ByteSource } from '../core/zip';

/** Documents/Diary: included in the iPhone's iCloud / computer backup by iOS. */
export const diaryRoot = () => new Directory(Paths.document, 'Diary');
/** Where expo-audio writes while recording (directory: 'document'). */
export const recorderDir = () => new Directory(Paths.document, 'ExpoAudio');
/** Small JSON notes about recordings in progress, for crash recovery. */
export const inflightDir = () => new Directory(Paths.document, 'Inflight');
/** Files we could not make sense of are moved here, never deleted. */
export const unrecoverableDir = () => new Directory(Paths.document, 'Diary', '_unrecoverable');

export function ensureDir(d: Directory) {
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
}

function parentOf(f: File) {
  return f.parentDirectory;
}

export function fileSource(file: File): ByteSource {
  const size = file.size ?? 0;
  return {
    size,
    async read(offset, length) {
      const h = file.open(FileMode.ReadOnly);
      try {
        h.offset = offset;
        return await h.readBytes(length);
      } finally {
        h.close();
      }
    },
  };
}

export function fileSink(file: File): ByteSink & { close(): void } {
  ensureDir(parentOf(file));
  if (file.exists) file.delete();
  file.create({ intermediates: true });
  const h = file.open(FileMode.WriteOnly);
  return {
    write: (b) => h.writeBytes(b),
    close: () => h.close(),
  };
}

export function expoDiaryFS(root: Directory = diaryRoot()): DiaryFS {
  ensureDir(root);
  const f = (rel: string) => new File(root, rel);
  return {
    exists: (rel) => f(rel).exists,
    size: (rel) => f(rel).size ?? 0,
    source: (rel) => fileSource(f(rel)),
    readText: (rel) => f(rel).text(),
    async writeText(rel, text) {
      const target = f(rel);
      ensureDir(parentOf(target));
      const tmp = f(`${rel}.tmp`);
      if (tmp.exists) tmp.delete();
      tmp.create();
      tmp.write(text);
      tmp.move(target, { overwrite: true });
    },
    create(rel) {
      return fileSink(f(rel));
    },
    move(a, b) {
      const dest = f(b);
      ensureDir(parentOf(dest));
      f(a).move(dest, { overwrite: true });
    },
    remove(rel) {
      const x = f(rel);
      if (x.exists) x.delete();
    },
    listFiles() {
      const out: string[] = [];
      const base = root.uri.endsWith('/') ? root.uri : root.uri + '/';
      const walk = (d: Directory) => {
        for (const e of d.list()) {
          if (e instanceof Directory) {
            if (e.name.startsWith('_')) continue;
            walk(e);
          } else out.push(decodeURIComponent(e.uri.slice(base.length)));
        }
      };
      if (root.exists) walk(root);
      return out.sort();
    },
    freeBytes: () => Paths.availableDiskSpace,
  };
}
