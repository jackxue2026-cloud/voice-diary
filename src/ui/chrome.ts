import { useSyncExternalStore } from 'react';

/** Tiny shared flag so the Today screen can hide the tab bar while you're recording. */
let immersive = false;
const subs = new Set<() => void>();
export function setImmersive(v: boolean) {
  if (immersive === v) return;
  immersive = v;
  subs.forEach((f) => f());
}
export function useImmersive() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => immersive,
  );
}
