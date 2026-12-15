import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { applyRestore, backupSet, estimateBackupBytes, exportBackup, inspectBackup, type RestorePlan } from '../core/backup';
import type { DiaryFS } from '../core/library';
import type { Repo } from '../core/repo';
import { fileSink, fileSource } from './expoFS';

export type ExportOutcome =
  | { kind: 'done'; recordings: number; bytes: number; missing: number }
  | { kind: 'empty' }
  | { kind: 'no-space'; needed: number };

export async function exportAndShare(
  repo: Repo,
  fs: DiaryFS,
  appName: string,
  appVersion: string,
  onProgress: (done: number, total: number) => void,
): Promise<ExportOutcome> {
  const set = backupSet(repo);
  if (!set.length) return { kind: 'empty' };
  const needed = estimateBackupBytes(fs, set);
  if (Paths.availableDiskSpace < needed + 20 * 1024 * 1024) return { kind: 'no-space', needed };
  const today = new Date();
  const stamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const file = new File(Paths.cache, `${appName.replace(/\s+/g, '')}-backup-${stamp}.zip`);
  const sink = fileSink(file);
  let result;
  try {
    result = await exportBackup(repo, fs, sink, { appName, appVersion, onProgress });
  } catch (e) {
    sink.close();
    if (file.exists) file.delete();
    throw e;
  }
  sink.close();
  try {
    await Sharing.shareAsync(file.uri, { mimeType: 'application/zip', UTI: 'public.zip-archive', dialogTitle: file.name });
    repo.setSetting('lastBackupAt', String(Date.now()));
  } finally {
    // The share sheet has copied/saved it by now; don't keep a second copy taking space.
    if (file.exists) file.delete();
  }
  return { kind: 'done', recordings: result.recordings, bytes: result.bytes, missing: result.missing.length };
}

export interface PickedBackup {
  plan: RestorePlan;
  cleanup(): void;
}

/** Let the person pick a file, then inspect it without changing anything. */
export async function pickBackup(repo: Repo): Promise<PickedBackup | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: ['application/zip', 'application/octet-stream', '*/*'], copyToCacheDirectory: true });
  if (res.canceled || !res.assets?.[0]) return null;
  const file = new File(res.assets[0].uri);
  const cleanup = () => {
    try {
      if (file.exists && file.uri.startsWith(Paths.cache.uri)) file.delete();
    } catch {}
  };
  try {
    const plan = await inspectBackup(fileSource(file), repo);
    return { plan, cleanup };
  } catch (e) {
    cleanup();
    throw e;
  }
}

export { applyRestore };
