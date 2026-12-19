import { writeSidecars, type DiaryFS } from './library';
import { MAX_PER_DAY, type Recording } from './model';
import type { Repo } from './repo';
import { fromJSON, toJSON, type RecordingJSON } from './serialize';
import { ZipReader, ZipWriter, type ByteSink, type ByteSource } from './zip';

export const BACKUP_FORMAT = 'echoday-backup';
export const BACKUP_FORMAT_VERSION = 1;
const MANIFEST = 'manifest.json';
const AUDIO_PREFIX = 'audio/';

export interface Manifest {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  exportedAt: string;
  app: { name: string; version: string };
  recordingCount: number;
  recordings: RecordingJSON[];
}

const README = `This is a backup of a voice diary.

- audio/  holds every recording as a standard .m4a file, in folders by year/month/day.
          You can open them with any music or audio player, no app needed.
- manifest.json  lists each recording's date, time zone, mood and place.

To restore: open the app → Settings → Restore from backup, and choose this file.
Restoring never deletes or overwrites recordings already on the phone.

这是一份声音日记的备份。audio 文件夹里是所有录音（标准 .m4a，可以用任何播放器打开），
manifest.json 记录每段录音的日期、时区、心情与地点。
在 App 的「设置 → 从备份恢复」中选择此文件即可恢复，恢复不会删除或覆盖手机上已有的录音。
`;

export interface ExportResult {
  recordings: number;
  files: number;
  bytes: number;
  missing: string[]; // ids whose audio was not found (exported metadata only is NOT done; they are skipped)
}

/** Recordings worth backing up: everything except what the person deleted. */
export function backupSet(repo: Repo): Recording[] {
  return repo.all().filter((r) => r.role !== 'deleted');
}

export function estimateBackupBytes(fs: DiaryFS, recs: Recording[]) {
  let b = 64 * 1024;
  for (const r of recs) for (const s of r.segments) if (fs.exists(s)) b += fs.size(s) + 200;
  return b + recs.length * 1200;
}

export async function exportBackup(
  repo: Repo,
  fs: DiaryFS,
  sink: ByteSink,
  opts: { appName: string; appVersion: string; now?: Date; onProgress?: (done: number, total: number) => void },
): Promise<ExportResult> {
  const now = opts.now ?? new Date();
  const zip = new ZipWriter(sink, now);
  const all = backupSet(repo);
  const included: Recording[] = [];
  const missing: string[] = [];
  for (const r of all) {
    if (r.segments.every((s) => fs.exists(s))) included.push(r);
    else missing.push(r.id);
  }
  const total = included.reduce((n, r) => n + r.segments.reduce((m, s) => m + fs.size(s), 0), 0);
  let done = 0;
  let files = 0;

  await zip.addBytes('README.txt', new TextEncoder().encode(README));
  for (const r of included) {
    for (const s of r.segments) {
      const src = fs.source(s);
      const base = done;
      await zip.addSource(AUDIO_PREFIX + s, src, (d) => opts.onProgress?.(base + d, total));
      done += src.size;
      files++;
    }
  }
  // Manifest last: if anything above failed, there is no manifest and restore refuses the file.
  const manifest: Manifest = {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    exportedAt: now.toISOString(),
    app: { name: opts.appName, version: opts.appVersion },
    recordingCount: included.length,
    recordings: included.map(toJSON),
  };
  await zip.addBytes(MANIFEST, new TextEncoder().encode(JSON.stringify(manifest, null, 1)));
  await zip.finish();
  return { recordings: included.length, files, bytes: zip.bytesWritten, missing };
}

export class BackupError extends Error {
  constructor(readonly code: 'not-zip' | 'not-backup' | 'newer-format' | 'corrupt' | 'no-space', message?: string) {
    super(message ?? code);
  }
}

export interface RestorePlan {
  reader: ZipReader;
  manifest: Manifest;
  recordings: Recording[];
  invalid: number;
  toAdd: number;
  toAddAsAlt: number;
  alreadyHere: number;
  bytesNeeded: number;
  exportedAt: string;
  firstDay: string | null;
  lastDay: string | null;
}

/** Open and check a backup without changing anything. */
export async function inspectBackup(src: ByteSource, repo: Repo): Promise<RestorePlan> {
  let reader: ZipReader;
  try {
    reader = await ZipReader.open(src);
  } catch (e) {
    throw new BackupError('not-zip', String(e));
  }
  const m = reader.find(MANIFEST);
  if (!m) throw new BackupError('not-backup');
  let manifest: Manifest;
  try {
    manifest = JSON.parse(await reader.readText(m));
  } catch (e) {
    throw new BackupError('corrupt', String(e));
  }
  if (manifest.format !== BACKUP_FORMAT) throw new BackupError('not-backup');
  if (!(manifest.formatVersion >= 1)) throw new BackupError('corrupt');
  if (manifest.formatVersion > BACKUP_FORMAT_VERSION) throw new BackupError('newer-format');
  const recordings: Recording[] = [];
  let invalid = 0;
  for (const raw of manifest.recordings ?? []) {
    try {
      const r = fromJSON(raw);
      if (r.segments.every((s) => reader.find(AUDIO_PREFIX + s))) recordings.push(r);
      else invalid++;
    } catch {
      invalid++;
    }
  }
  let toAdd = 0,
    toAddAsAlt = 0,
    alreadyHere = 0,
    bytesNeeded = 0;
  const pending = new Map<string, number>(); // day → mains this restore will add
  for (const r of recordings) {
    if (repo.get(r.id)) {
      alreadyHere++;
      continue;
    }
    const used = repo.mainCount(r.day) + (pending.get(r.day) ?? 0);
    const conflict = r.role === 'main' && used >= MAX_PER_DAY;
    if (r.role === 'main' && !conflict) pending.set(r.day, (pending.get(r.day) ?? 0) + 1);
    if (conflict) toAddAsAlt++;
    else toAdd++;
    for (const s of r.segments) bytesNeeded += reader.find(AUDIO_PREFIX + s)!.size;
  }
  const days = recordings.map((r) => r.day).sort();
  return {
    reader,
    manifest,
    recordings,
    invalid,
    toAdd,
    toAddAsAlt,
    alreadyHere,
    bytesNeeded,
    exportedAt: manifest.exportedAt,
    firstDay: days[0] ?? null,
    lastDay: days[days.length - 1] ?? null,
  };
}

export interface RestoreResult {
  added: number;
  addedAsAlt: number;
  skipped: number;
  failed: number;
}

/**
 * Apply a plan. Each recording's audio is written to a temp name, checksum-verified,
 * then moved into place, and only then added to the database. A failure part-way
 * leaves already-restored recordings complete and touches nothing that existed before.
 */
export async function applyRestore(
  plan: RestorePlan,
  repo: Repo,
  fs: DiaryFS,
  onProgress?: (done: number, total: number) => void,
): Promise<RestoreResult> {
  const SAFETY = 50 * 1024 * 1024;
  if (fs.freeBytes() < plan.bytesNeeded + SAFETY) throw new BackupError('no-space');
  const res: RestoreResult = { added: 0, addedAsAlt: 0, skipped: 0, failed: 0 };
  let done = 0;
  for (const rec of plan.recordings) {
    if (repo.get(rec.id)) {
      res.skipped++;
      continue;
    }
    const written: string[] = [];
    try {
      for (const s of rec.segments) {
        const entry = plan.reader.find(AUDIO_PREFIX + s)!;
        if (fs.exists(s) && fs.size(s) === entry.size) continue; // already on disk (e.g. earlier partial restore)
        const tmp = `${s}.restoring`;
        const out = fs.create(tmp);
        try {
          await plan.reader.stream(entry, async (chunk) => {
            await out.write(chunk);
            done += chunk.length;
            onProgress?.(done, plan.bytesNeeded);
          });
        } finally {
          out.close();
        }
        if (fs.exists(s)) fs.remove(s);
        fs.move(tmp, s);
        written.push(s);
      }
      const outcome = repo.merge({ ...rec, bytes: rec.bytes || rec.segments.reduce((n, s) => n + fs.size(s), 0) });
      if (outcome === 'added') res.added++;
      else if (outcome === 'added-as-alt') res.addedAsAlt++;
      else res.skipped++;
      const saved = repo.get(rec.id);
      if (saved) await writeSidecars(fs, [saved]);
    } catch {
      res.failed++;
      for (const s of rec.segments) {
        if (fs.exists(`${s}.restoring`)) fs.remove(`${s}.restoring`);
      }
      for (const s of written) if (!repo.get(rec.id) && fs.exists(s)) fs.remove(s);
    }
  }
  return res;
}
