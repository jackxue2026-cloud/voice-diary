/**
 * Minimal streaming ZIP (store-only, ZIP64-capable) writer and reader.
 *
 * Audio is already compressed, so entries are STORED. This keeps memory flat
 * (we stream 1 MB chunks) and produces archives any OS can open without this app.
 * ZIP64 records are emitted automatically when offsets/sizes/counts overflow 32 bits,
 * so a decade of recordings (> 4 GB) still exports to one file.
 */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256 * 8);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  // slicing-by-8 tables
  for (let n = 0; n < 256; n++) {
    let c = t[n];
    for (let k = 1; k < 8; k++) {
      c = t[c & 0xff] ^ (c >>> 8);
      t[k * 256 + n] = c >>> 0;
    }
  }
  return t;
})();

export function crc32Update(crc: number, buf: Uint8Array): number {
  let c = ~crc >>> 0;
  let i = 0;
  const n = buf.length;
  const T = CRC_TABLE;
  while (n - i >= 8) {
    const a = (c ^ (buf[i] | (buf[i + 1] << 8) | (buf[i + 2] << 16) | (buf[i + 3] << 24))) >>> 0;
    c =
      T[1792 + (a & 0xff)] ^
      T[1536 + ((a >>> 8) & 0xff)] ^
      T[1280 + ((a >>> 16) & 0xff)] ^
      T[1024 + (a >>> 24)] ^
      T[768 + buf[i + 4]] ^
      T[512 + buf[i + 5]] ^
      T[256 + buf[i + 6]] ^
      T[buf[i + 7]];
    i += 8;
  }
  while (i < n) c = T[(c ^ buf[i++]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

export function crc32(buf: Uint8Array) {
  return crc32Update(0, buf);
}

/** Random-access byte source (a file on disk, or memory in tests). */
export interface ByteSource {
  readonly size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
}

/** Append-only byte sink. */
export interface ByteSink {
  write(bytes: Uint8Array): Promise<void>;
}

export const CHUNK = 1024 * 1024;
const U32 = 0xffffffff;
const U16 = 0xffff;

const enc = new TextEncoder();
const dec = new TextDecoder();

class Buf {
  private parts: number[] = [];
  u16(v: number) {
    this.parts.push(v & 0xff, (v >>> 8) & 0xff);
    return this;
  }
  u32(v: number) {
    this.parts.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
    return this;
  }
  u64(v: number) {
    const lo = v % 0x100000000;
    const hi = Math.floor(v / 0x100000000);
    return this.u32(lo).u32(hi);
  }
  bytes(b: Uint8Array) {
    for (let i = 0; i < b.length; i++) this.parts.push(b[i]);
    return this;
  }
  done() {
    return Uint8Array.from(this.parts);
  }
}

function dosDateTime(d: Date) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  const year = Math.max(1980, d.getFullYear());
  const date = ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}

interface CentralEntry {
  name: Uint8Array;
  crc: number;
  size: number;
  offset: number;
  time: number;
  date: number;
}

export type ProgressFn = (doneBytes: number) => void;

export class ZipWriter {
  private offset = 0;
  private entries: CentralEntry[] = [];
  private finished = false;

  constructor(private sink: ByteSink, private now: Date = new Date()) {}

  private async out(b: Uint8Array) {
    await this.sink.write(b);
    this.offset += b.length;
  }

  async addBytes(name: string, data: Uint8Array) {
    const src: ByteSource = {
      size: data.length,
      read: async (o, l) => data.subarray(o, o + l),
    };
    await this.addSource(name, src);
  }

  /**
   * Two passes over the source: first for the CRC, then to copy. Reading twice is cheap
   * compared to writing, and it lets us emit a plain local header every unzip tool accepts.
   */
  async addSource(name: string, src: ByteSource, onProgress?: ProgressFn) {
    if (this.finished) throw new Error('zip already finished');
    let crc = 0;
    for (let o = 0; o < src.size; o += CHUNK) {
      crc = crc32Update(crc, await src.read(o, Math.min(CHUNK, src.size - o)));
    }
    const nameBytes = enc.encode(name);
    const { time, date } = dosDateTime(this.now);
    const big = src.size >= U32;
    const localOffset = this.offset;

    const header = new Buf()
      .u32(0x04034b50)
      .u16(big ? 45 : 20) // version needed
      .u16(0x0800) // UTF-8 names
      .u16(0) // stored
      .u16(time)
      .u16(date)
      .u32(crc)
      .u32(big ? U32 : src.size)
      .u32(big ? U32 : src.size)
      .u16(nameBytes.length)
      .u16(big ? 20 : 0)
      .bytes(nameBytes);
    if (big) header.u16(0x0001).u16(16).u64(src.size).u64(src.size);
    await this.out(header.done());

    for (let o = 0; o < src.size; o += CHUNK) {
      const chunk = await src.read(o, Math.min(CHUNK, src.size - o));
      await this.out(chunk);
      onProgress?.(o + chunk.length);
    }
    this.entries.push({ name: nameBytes, crc, size: src.size, offset: localOffset, time, date });
  }

  async finish() {
    if (this.finished) return;
    this.finished = true;
    const cdStart = this.offset;
    for (const e of this.entries) {
      const needSize = e.size >= U32;
      const needOffset = e.offset >= U32;
      const extra = new Buf();
      if (needSize || needOffset) {
        const fields = new Buf();
        if (needSize) fields.u64(e.size).u64(e.size);
        if (needOffset) fields.u64(e.offset);
        const f = fields.done();
        extra.u16(0x0001).u16(f.length).bytes(f);
      }
      const extraBytes = extra.done();
      const rec = new Buf()
        .u32(0x02014b50)
        .u16(0x031e) // made by: unix, 3.0
        .u16(needSize || needOffset ? 45 : 20)
        .u16(0x0800)
        .u16(0)
        .u16(e.time)
        .u16(e.date)
        .u32(e.crc)
        .u32(needSize ? U32 : e.size)
        .u32(needSize ? U32 : e.size)
        .u16(e.name.length)
        .u16(extraBytes.length)
        .u16(0) // comment
        .u16(0) // disk
        .u16(0) // internal attrs
        .u32((0o100644 << 16) >>> 0) // external attrs: regular file rw-r--r--
        .u32(needOffset ? U32 : e.offset)
        .bytes(e.name)
        .bytes(extraBytes);
      await this.out(rec.done());
    }
    const cdSize = this.offset - cdStart;
    const count = this.entries.length;
    const zip64 = count >= U16 || cdStart >= U32 || cdSize >= U32;
    if (zip64) {
      const z64Start = this.offset;
      await this.out(
        new Buf()
          .u32(0x06064b50)
          .u64(44)
          .u16(45)
          .u16(45)
          .u32(0)
          .u32(0)
          .u64(count)
          .u64(count)
          .u64(cdSize)
          .u64(cdStart)
          .done(),
      );
      await this.out(new Buf().u32(0x07064b50).u32(0).u64(z64Start).u32(1).done());
    }
    await this.out(
      new Buf()
        .u32(0x06054b50)
        .u16(0)
        .u16(0)
        .u16(zip64 ? U16 : count)
        .u16(zip64 ? U16 : count)
        .u32(zip64 ? U32 : cdSize)
        .u32(zip64 ? U32 : cdStart)
        .u16(0)
        .done(),
    );
  }

  get bytesWritten() {
    return this.offset;
  }
}

export interface ZipEntry {
  name: string;
  size: number;
  compressedSize: number;
  method: number;
  crc: number;
  localHeaderOffset: number;
}

const rd16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const rd32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const rd64 = (b: Uint8Array, o: number) => rd32(b, o) + rd32(b, o + 4) * 0x100000000;

export class ZipFormatError extends Error {}

export class ZipReader {
  private constructor(private src: ByteSource, readonly entries: ZipEntry[]) {}

  static async open(src: ByteSource): Promise<ZipReader> {
    if (src.size < 22) throw new ZipFormatError('File too small to be a ZIP archive');
    const tailLen = Math.min(src.size, 22 + 0xffff + 20);
    const tailStart = src.size - tailLen;
    const tail = await src.read(tailStart, tailLen);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (rd32(tail, i) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new ZipFormatError('End of central directory not found');
    let count = rd16(tail, eocd + 10);
    let cdSize = rd32(tail, eocd + 12);
    let cdOffset = rd32(tail, eocd + 16);
    if (count === U16 || cdSize === U32 || cdOffset === U32) {
      const locAt = eocd - 20;
      if (locAt < 0 || rd32(tail, locAt) !== 0x07064b50) throw new ZipFormatError('ZIP64 locator missing');
      const z64Offset = rd64(tail, locAt + 8);
      const z = await src.read(z64Offset, 56);
      if (rd32(z, 0) !== 0x06064b50) throw new ZipFormatError('ZIP64 end record missing');
      count = rd64(z, 32);
      cdSize = rd64(z, 40);
      cdOffset = rd64(z, 48);
    }
    if (cdOffset + cdSize > src.size) throw new ZipFormatError('Central directory out of range (truncated file?)');
    const cd = await src.read(cdOffset, cdSize);
    const entries: ZipEntry[] = [];
    let p = 0;
    for (let i = 0; i < count; i++) {
      if (rd32(cd, p) !== 0x02014b50) throw new ZipFormatError('Corrupt central directory');
      const method = rd16(cd, p + 10);
      const crc = rd32(cd, p + 16);
      let compressedSize = rd32(cd, p + 20);
      let size = rd32(cd, p + 24);
      const nameLen = rd16(cd, p + 28);
      const extraLen = rd16(cd, p + 30);
      const commentLen = rd16(cd, p + 32);
      let localHeaderOffset = rd32(cd, p + 42);
      const name = dec.decode(cd.subarray(p + 46, p + 46 + nameLen));
      let e = p + 46 + nameLen;
      const extraEnd = e + extraLen;
      while (e + 4 <= extraEnd) {
        const id = rd16(cd, e);
        const len = rd16(cd, e + 2);
        if (id === 0x0001) {
          let q = e + 4;
          if (size === U32) {
            size = rd64(cd, q);
            q += 8;
          }
          if (compressedSize === U32) {
            compressedSize = rd64(cd, q);
            q += 8;
          }
          if (localHeaderOffset === U32) localHeaderOffset = rd64(cd, q);
        }
        e += 4 + len;
      }
      entries.push({ name, size, compressedSize, method, crc, localHeaderOffset });
      p = extraEnd + commentLen;
    }
    return new ZipReader(src, entries);
  }

  find(name: string) {
    return this.entries.find((e) => e.name === name);
  }

  private async dataOffset(entry: ZipEntry) {
    const h = await this.src.read(entry.localHeaderOffset, 30);
    if (rd32(h, 0) !== 0x04034b50) throw new ZipFormatError(`Bad local header for ${entry.name}`);
    return entry.localHeaderOffset + 30 + rd16(h, 26) + rd16(h, 28);
  }

  /** Stream an entry's bytes chunk by chunk, verifying the CRC at the end. */
  async stream(entry: ZipEntry, onChunk: (chunk: Uint8Array) => Promise<void> | void) {
    if (entry.method !== 0) throw new ZipFormatError(`Unsupported compression for ${entry.name}`);
    const start = await this.dataOffset(entry);
    if (start + entry.size > this.src.size) throw new ZipFormatError(`Entry ${entry.name} is truncated`);
    let crc = 0;
    for (let o = 0; o < entry.size; o += CHUNK) {
      const chunk = await this.src.read(start + o, Math.min(CHUNK, entry.size - o));
      crc = crc32Update(crc, chunk);
      await onChunk(chunk);
    }
    if (crc !== entry.crc) throw new ZipFormatError(`Checksum mismatch for ${entry.name}`);
  }

  async readAll(entry: ZipEntry): Promise<Uint8Array> {
    const out = new Uint8Array(entry.size);
    let o = 0;
    await this.stream(entry, (c) => {
      out.set(c, o);
      o += c.length;
    });
    return out;
  }

  async readText(entry: ZipEntry) {
    return dec.decode(await this.readAll(entry));
  }
}
