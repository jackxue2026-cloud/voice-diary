// Web preview only.
import { applyRestore } from '../core/backup';
export async function exportAndShare(): Promise<any> {
  return { kind: 'empty' };
}
export async function pickBackup(): Promise<null> {
  return null;
}
export type PickedBackup = { plan: any; cleanup(): void };
export { applyRestore };
