/**
 * App-wide "one thing plays at a time" rule. Every player claims playback before it
 * starts; the previous owner is paused (and its UI flips back to ▶). Recording stops all.
 */
export type PlaybackHandle = { pause(): void };

let current: PlaybackHandle | null = null;

export function claimPlayback(h: PlaybackHandle) {
  if (current && current !== h) current.pause();
  current = h;
}

export function releasePlayback(h: PlaybackHandle) {
  if (current === h) current = null;
}

export function stopAllPlayback() {
  const c = current;
  current = null;
  c?.pause();
}

export function currentPlayback() {
  return current;
}
