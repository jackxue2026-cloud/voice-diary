/**
 * App-wide "one thing plays at a time" rule. Every player claims playback before it
 * starts; the previous owner is stopped: paused AND rewound to the start, so only one
 * part ever shows progress or red. A paused part keeps the claim, so it is rewound too as
 * soon as another part starts. Recording stops all.
 */
export type PlaybackHandle = { pause(): void; stop?(): void };

const halt = (h: PlaybackHandle) => {
  // A player whose screen is gone must never take the app down with it.
  try {
    if (h.stop) h.stop();
    else h.pause();
  } catch {
    // ignore
  }
};

let current: PlaybackHandle | null = null;

export function claimPlayback(h: PlaybackHandle) {
  if (current && current !== h) halt(current);
  current = h;
}

export function releasePlayback(h: PlaybackHandle) {
  if (current === h) current = null;
}

export function stopAllPlayback() {
  const c = current;
  current = null;
  if (c) halt(c);
}

export function currentPlayback() {
  return current;
}
