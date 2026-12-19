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

/**
 * Native audio calls (pause/seek of the old part, audio-session setup, play of the new part) are
 * asynchronous. When parts were switched quickly they could finish out of order, e.g. an
 * audio-session change landing after play() and silencing it. Every native step now runs through
 * this queue, strictly one after another, in the order the taps happened.
 */
let chain: Promise<unknown> = Promise.resolve();
export function serial(fn: () => unknown | Promise<unknown>): Promise<void> {
  const next = chain.then(fn).then(
    () => undefined,
    () => undefined,
  );
  chain = next;
  return next;
}

/**
 * The audio session only needs to be set for playback once. Re-applying it on every tap could
 * briefly interrupt the part that had just started. The recorder marks it dirty when it switches
 * the session to recording.
 */
let playbackModeReady = false;
export async function ensurePlaybackMode(apply: () => Promise<unknown>) {
  if (playbackModeReady) return;
  await apply();
  playbackModeReady = true;
}
export function audioModeChanged() {
  playbackModeReady = false;
}
