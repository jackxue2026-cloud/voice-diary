import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyRestore, BackupError, exportBackup, inspectBackup } from '../src/core/backup';
import { rebuildFromSidecars, segmentPath, writeSidecars } from '../src/core/library';
import { Repo } from '../src/core/repo';
import { migrate } from '../src/core/sql';
import { crc32, ZipReader, ZipWriter } from '../src/core/zip';
import { nodeDriver } from './helpers/nodeDriver';
import { fileSink, fileSource, nodeFS, tempDir } from './helpers/nodeFS';

function fakeAudio(n: number, seed: number) {
  const b = new Uint8Array(n);
  let x = seed;
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    b[i] = x >>> 24;
  }
  return b;
}

function device(name: string) {
  const root = tempDir(`${name}-`);
  const dfs = nodeFS(root);
  const db = nodeDriver(path.join(root, '..', `${path.basename(root)}.db`));
  migrate(db);
  return { root, dfs, db, repo: new Repo(db) };
}

async function record(d: ReturnType<typeof device>, day: string, bytes: number, extra: object = {}) {
  const id = `id${Math.random().toString(36).slice(2, 10)}`;
  const seg = segmentPath(day, id, 0);
  const data = fakeAudio(bytes, bytes + day.length);
  const out = d.dfs.create(seg);
  await out.write(data);
  out.close();
  const changed = d.repo.addAsMain({
    id,
    day,
    createdAt: Date.parse(`${day}T10:00:00Z`),
    timeZone: 'Asia/Taipei',
    utcOffset: 480,
    durationMs: 42000,
    bytes,
    segments: [seg],
    mood: 4,
    moodWord: '晴朗',
    place: { name: '大安区, 台北市', lat: 25.03, lon: 121.54 },
    ...extra,
  });
  await writeSidecars(d.dfs, changed);
  return { id, seg, data };
}

describe('crc32', () => {
  it('matches the reference value', () => {
    expect(crc32(new TextEncoder().encode('123456789')).toString(16)).toBe('cbf43926');
  });
});

describe('zip', () => {
  it('round-trips and is readable by the system unzip tool', async () => {
    const dir = tempDir('zip-');
    const file = path.join(dir, 'a.zip');
    const sink = fileSink(file);
    const w = new ZipWriter(sink);
    const big = fakeAudio(3 * 1024 * 1024 + 17, 7); // spans several chunks
    await w.addBytes('hello/世界.txt', new TextEncoder().encode('你好'));
    await w.addBytes('big.bin', big);
    await w.finish();
    sink.close();
    expect(() => execFileSync('unzip', ['-tq', file])).not.toThrow();
    const r = await ZipReader.open(fileSource(file));
    expect(await r.readText(r.find('hello/世界.txt')!)).toBe('你好');
    expect(Buffer.from(await r.readAll(r.find('big.bin')!)).equals(Buffer.from(big))).toBe(true);
  });

  it('writes valid ZIP64 when there are more than 65535 entries', async () => {
    const dir = tempDir('zip64-');
    const file = path.join(dir, 'b.zip');
    const sink = fileSink(file);
    const w = new ZipWriter(sink);
    const one = new Uint8Array([1]);
    for (let i = 0; i < 65540; i++) await w.addBytes(`f${i}`, one);
    await w.finish();
    sink.close();
    const r = await ZipReader.open(fileSource(file));
    expect(r.entries).toHaveLength(65540);
    expect(() => execFileSync('unzip', ['-tq', file], { maxBuffer: 1 << 26 })).not.toThrow();
  });

  it('detects corruption and truncation', async () => {
    const dir = tempDir('zipbad-');
    const file = path.join(dir, 'c.zip');
    const sink = fileSink(file);
    const w = new ZipWriter(sink);
    await w.addBytes('data.bin', fakeAudio(5000, 1));
    await w.finish();
    sink.close();
    const bytes = fs.readFileSync(file);
    bytes[100] ^= 0xff; // flip a bit inside the data
    fs.writeFileSync(file, bytes);
    const r = await ZipReader.open(fileSource(file));
    await expect(r.readAll(r.find('data.bin')!)).rejects.toThrow(/Checksum/);
    fs.writeFileSync(file, bytes.subarray(0, 3000));
    await expect(ZipReader.open(fileSource(file))).rejects.toThrow();
  });
});

describe('backup and restore', () => {
  it('restores everything onto a new phone exactly', async () => {
    const oldPhone = device('old');
    const a = await record(oldPhone, '2025-12-15', 200_000);
    const b = await record(oldPhone, '2026-12-15', 1_500_000);
    const replaced = await record(oldPhone, '2026-12-15', 50_000); // a second recording the same day
    expect(oldPhone.repo.mainCount('2026-12-15')).toBe(2);
    const deleted = await record(oldPhone, '2026-01-01', 1000);
    oldPhone.repo.remove(deleted.id);

    const zipPath = path.join(tempDir('out-'), 'backup.zip');
    const sink = fileSink(zipPath);
    const progress: number[] = [];
    const res = await exportBackup(oldPhone.repo, oldPhone.dfs, sink, {
      appName: 'Echoday',
      appVersion: '1.0.0',
      onProgress: (d) => progress.push(d),
    });
    sink.close();
    expect(res.recordings).toBe(3); // deleted one is not exported
    expect(res.missing).toEqual([]);
    expect(progress.at(-1)).toBe(200_000 + 1_500_000 + 50_000);
    // Anyone can open it without the app
    const listing = execFileSync('unzip', ['-l', zipPath]).toString();
    expect(listing).toContain('audio/2026/12/2026-12-15/');
    expect(listing).toContain('README.txt');

    const newPhone = device('new');
    const plan = await inspectBackup(fileSource(zipPath), newPhone.repo);
    expect([plan.toAdd, plan.toAddAsAlt, plan.alreadyHere, plan.invalid]).toEqual([3, 0, 0, 0]);
    const out = await applyRestore(plan, newPhone.repo, newPhone.dfs);
    expect(out).toEqual({ added: 3, addedAsAlt: 0, skipped: 0, failed: 0 });
    for (const x of [a, b, replaced]) {
      const r = newPhone.repo.get(x.id)!;
      expect(r).toEqual(oldPhone.repo.get(x.id));
      expect(Buffer.from(fs.readFileSync(path.join(newPhone.root, x.seg))).equals(Buffer.from(x.data))).toBe(true);
    }
    expect(newPhone.repo.mains('2026-12-15').map((r) => r.id).sort()).toEqual([b.id, replaced.id].sort());
    expect(newPhone.repo.get(deleted.id)).toBeNull();

    // Restoring the same file again is a no-op
    const again = await applyRestore(await inspectBackup(fileSource(zipPath), newPhone.repo), newPhone.repo, newPhone.dfs);
    expect(again).toEqual({ added: 0, addedAsAlt: 0, skipped: 3, failed: 0 });
  });

  it('never overwrites recordings already on the phone', async () => {
    const p1 = device('p1');
    await record(p1, '2026-12-15', 10_000);
    const zipPath = path.join(tempDir('out-'), 'b.zip');
    const sink = fileSink(zipPath);
    await exportBackup(p1.repo, p1.dfs, sink, { appName: 'E', appVersion: '1' });
    sink.close();

    const p2 = device('p2');
    const mine = [await record(p2, '2026-12-15', 20_000), await record(p2, '2026-12-15', 21_000), await record(p2, '2026-12-15', 22_000)];
    const plan = await inspectBackup(fileSource(zipPath), p2.repo);
    expect(plan.toAddAsAlt).toBe(1); // the day is already full
    const res = await applyRestore(plan, p2.repo, p2.dfs);
    expect(res.addedAsAlt).toBe(1);
    expect(p2.repo.mains('2026-12-15').map((r) => r.id)).toEqual(mine.map((m) => m.id));
    expect(p2.repo.dayVersions('2026-12-15')).toHaveLength(4);
  });

  it('refuses when there is not enough space, changing nothing', async () => {
    const p1 = device('s1');
    await record(p1, '2026-12-15', 100_000);
    const zipPath = path.join(tempDir('out-'), 'c.zip');
    const sink = fileSink(zipPath);
    await exportBackup(p1.repo, p1.dfs, sink, { appName: 'E', appVersion: '1' });
    sink.close();
    const root = tempDir('full-');
    const full = nodeFS(root, () => 1000);
    const db = nodeDriver();
    migrate(db);
    const repo = new Repo(db);
    const plan = await inspectBackup(fileSource(zipPath), repo);
    await expect(applyRestore(plan, repo, full)).rejects.toBeInstanceOf(BackupError);
    expect(repo.all()).toHaveLength(0);
    expect(full.listFiles()).toHaveLength(0);
  });

  it('rejects files that are not backups, and corrupt backups restore nothing broken', async () => {
    const p = device('x');
    const junk = path.join(tempDir('junk-'), 'photo.jpg');
    fs.writeFileSync(junk, fakeAudio(5000, 3));
    await expect(inspectBackup(fileSource(junk), p.repo)).rejects.toMatchObject({ code: 'not-zip' });

    const p1 = device('c1');
    await record(p1, '2026-12-14', 300_000);
    await record(p1, '2026-12-15', 300_000);
    const zipPath = path.join(tempDir('out-'), 'd.zip');
    const sink = fileSink(zipPath);
    await exportBackup(p1.repo, p1.dfs, sink, { appName: 'E', appVersion: '1' });
    sink.close();
    const bytes = fs.readFileSync(zipPath);
    bytes[2000] ^= 0xff; // damage the first audio file
    fs.writeFileSync(zipPath, bytes);
    const plan = await inspectBackup(fileSource(zipPath), p.repo);
    const res = await applyRestore(plan, p.repo, p.dfs);
    expect(res.failed).toBe(1);
    expect(res.added).toBe(1);
    expect(p.dfs.listFiles().filter((f) => f.endsWith('.restoring'))).toEqual([]);
    for (const r of p.repo.all()) for (const s of r.segments) expect(p.dfs.exists(s)).toBe(true);
  });
});

describe('database loss', () => {
  it('can be rebuilt completely from the sidecar files', async () => {
    const d = device('rebuild');
    const a = await record(d, '2026-12-13', 1000);
    const b = await record(d, '2026-12-14', 1000);
    d.repo.setMood(b.id, 2, '累');
    await writeSidecars(d.dfs, [d.repo.get(b.id)!]);
    const before = d.repo.all();

    const fresh = nodeDriver();
    migrate(fresh);
    const repo2 = new Repo(fresh);
    const rep = await rebuildFromSidecars(d.dfs, repo2);
    expect(rep.added).toBe(2);
    expect(repo2.all()).toEqual(before);
    expect(repo2.get(a.id)!.place!.name).toBe('大安区, 台北市');
  });
});
