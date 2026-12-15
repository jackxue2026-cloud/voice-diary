import { parseDayKey, type DayKey } from './dates';
import type { Recording } from './model';
import type { Repo } from './repo';
import { fromJSON, toJSON } from './serialize';
import type { ByteSource } from './zip';

/**
 * Storage the diary needs, with every path relative to the diary root.
 * Device: expo-file-system under Documents/Diary. Tests: node:fs in a temp dir.
 */
export interface DiaryFS {
  exists(rel: string): boolean;
  size(rel: string): number;
  source(rel: string): ByteSource;
  readText(rel: string): Promise<string>;
  writeText(rel: string, text: string): Promise<void>; // must be atomic (tmp + rename)
  /** Open a new file for streaming writes; parent folders are created. */
  create(rel: string): { write(b: Uint8Array): Promise<void>; close(): void };
  move(fromRel: string, toRel: string): void;
  remove(rel: string): void;
  /** All file paths under the root (recursive). */
  listFiles(): string[];
  freeBytes(): number;
}

/** Folder for a day: 2026/12/2026-12-15 — readable by humans browsing a backup. */
export function dayFolder(day: DayKey) {
  const { year, month } = parseDayKey(day);
  return `${year}/${String(month).padStart(2, '0')}/${day}`;
}

export function segmentPath(day: DayKey, id: string, index: number, ext = 'm4a') {
  return `${dayFolder(day)}/${day}_${id}_${index + 1}.${ext}`;
}

export function sidecarPath(r: Pick<Recording, 'day' | 'id'>) {
  return `${dayFolder(r.day)}/${r.day}_${r.id}.json`;
}

export async function writeSidecars(fs: DiaryFS, recs: Recording[]) {
  for (const r of recs) await fs.writeText(sidecarPath(r), JSON.stringify(toJSON(r), null, 2));
}

export function deleteFiles(fs: DiaryFS, recs: Recording[]) {
  for (const r of recs) {
    for (const s of r.segments) if (fs.exists(s)) fs.remove(s);
    const sc = sidecarPath(r);
    if (fs.exists(sc)) fs.remove(sc);
  }
}

export interface RebuildReport {
  scanned: number;
  added: number;
  addedAsAlt: number;
  skipped: number;
  invalid: number;
  missingAudio: number;
}

/**
 * Rebuild the database from sidecar files. Safe to run any time: it only adds
 * what the database doesn't know about. Used after database corruption and
 * offered in Settings as "Rescan recordings".
 */
export async function rebuildFromSidecars(fs: DiaryFS, repo: Repo): Promise<RebuildReport> {
  const report: RebuildReport = { scanned: 0, added: 0, addedAsAlt: 0, skipped: 0, invalid: 0, missingAudio: 0 };
  for (const f of fs.listFiles()) {
    if (!f.endsWith('.json') || f.startsWith('.')) continue;
    report.scanned++;
    let rec: Recording;
    try {
      rec = fromJSON(JSON.parse(await fs.readText(f)));
    } catch {
      report.invalid++;
      continue;
    }
    if (!rec.segments.every((s) => fs.exists(s))) {
      report.missingAudio++;
      continue;
    }
    const res = repo.merge(rec);
    if (res === 'added') report.added++;
    else if (res === 'added-as-alt') {
      report.addedAsAlt++;
      await writeSidecars(fs, [repo.get(rec.id)!]);
    } else report.skipped++;
  }
  return report;
}

/** Check that a recording's audio is really on disk. */
export function audioIntact(fs: DiaryFS, r: Recording) {
  return r.segments.every((s) => fs.exists(s) && fs.size(s) > 0);
}
