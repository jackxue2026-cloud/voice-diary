import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { DiaryFS } from '../../src/core/library';
import type { ByteSink, ByteSource } from '../../src/core/zip';

export function tempDir(prefix = 'diary-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function fileSource(abs: string): ByteSource {
  const size = fs.statSync(abs).size;
  return {
    size,
    async read(offset, length) {
      const fd = fs.openSync(abs, 'r');
      try {
        const buf = Buffer.alloc(length);
        const n = fs.readSync(fd, buf, 0, length, offset);
        return new Uint8Array(buf.buffer, buf.byteOffset, n);
      } finally {
        fs.closeSync(fd);
      }
    },
  };
}

export function fileSink(abs: string): ByteSink & { close(): void } {
  const fd = fs.openSync(abs, 'w');
  return {
    async write(b) {
      fs.writeSync(fd, b);
    },
    close: () => fs.closeSync(fd),
  };
}

export function nodeFS(root: string, free = () => 10 * 1024 ** 3): DiaryFS {
  const abs = (rel: string) => path.join(root, rel);
  return {
    exists: (rel) => fs.existsSync(abs(rel)),
    size: (rel) => fs.statSync(abs(rel)).size,
    source: (rel) => fileSource(abs(rel)),
    readText: async (rel) => fs.readFileSync(abs(rel), 'utf8'),
    writeText: async (rel, text) => {
      fs.mkdirSync(path.dirname(abs(rel)), { recursive: true });
      fs.writeFileSync(abs(rel) + '.tmp', text);
      fs.renameSync(abs(rel) + '.tmp', abs(rel));
    },
    create(rel) {
      fs.mkdirSync(path.dirname(abs(rel)), { recursive: true });
      const fd = fs.openSync(abs(rel), 'w');
      return { write: async (b) => void fs.writeSync(fd, b), close: () => fs.closeSync(fd) };
    },
    move(a, b) {
      fs.mkdirSync(path.dirname(abs(b)), { recursive: true });
      fs.renameSync(abs(a), abs(b));
    },
    remove: (rel) => fs.rmSync(abs(rel), { force: true }),
    listFiles() {
      const out: string[] = [];
      const walk = (d: string) => {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          const p = path.join(d, e.name);
          if (e.isDirectory()) walk(p);
          else out.push(path.relative(root, p).split(path.sep).join('/'));
        }
      };
      if (fs.existsSync(root)) walk(root);
      return out.sort();
    },
    freeBytes: free,
  };
}
