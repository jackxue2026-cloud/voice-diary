import { describe, expect, it, vi } from 'vitest';
import { claimPlayback, currentPlayback, releasePlayback, stopAllPlayback } from '../src/platform/playback';

const handle = () => ({ pause: vi.fn(), stop: vi.fn() });

describe('one thing plays at a time', () => {
  it('starting a second clip pauses the first', () => {
    const a = handle();
    const b = handle();
    claimPlayback(a);
    claimPlayback(b);
    // the first one is reset to the start, not merely paused
    expect(a.stop).toHaveBeenCalledTimes(1);
    expect(a.pause).not.toHaveBeenCalled();
    expect(b.stop).not.toHaveBeenCalled();
    expect(currentPlayback()).toBe(b);
    stopAllPlayback();
  });

  it('switching back and forth always leaves exactly one playing', () => {
    const a = handle();
    const b = handle();
    claimPlayback(a);
    claimPlayback(b);
    claimPlayback(a);
    expect(b.stop).toHaveBeenCalledTimes(1);
    expect(a.stop).toHaveBeenCalledTimes(1);
    expect(currentPlayback()).toBe(a);
    stopAllPlayback();
  });

  it('replaying the same clip does not pause itself', () => {
    const a = handle();
    claimPlayback(a);
    claimPlayback(a);
    expect(a.stop).not.toHaveBeenCalled();
    expect(a.pause).not.toHaveBeenCalled();
    stopAllPlayback();
  });

  it('a paused clip releases ownership; a stale release is ignored', () => {
    const a = handle();
    const b = handle();
    claimPlayback(a);
    claimPlayback(b);
    releasePlayback(a); // a was already replaced, must not clear b
    expect(currentPlayback()).toBe(b);
    releasePlayback(b);
    expect(currentPlayback()).toBeNull();
  });

  it('recording stops whatever is playing', () => {
    const a = handle();
    claimPlayback(a);
    stopAllPlayback();
    expect(a.stop).toHaveBeenCalledTimes(1);
    expect(currentPlayback()).toBeNull();
  });

  it('with three parts, only the latest one keeps any progress', () => {
    const [a, b, c] = [handle(), handle(), handle()];
    claimPlayback(a);
    claimPlayback(b);
    claimPlayback(c);
    expect(a.stop).toHaveBeenCalledTimes(1);
    expect(b.stop).toHaveBeenCalledTimes(1);
    expect(c.stop).not.toHaveBeenCalled();
    stopAllPlayback();
  });

  it('a player without stop() is still paused', () => {
    const old = { pause: vi.fn() };
    claimPlayback(old);
    claimPlayback(handle());
    expect(old.pause).toHaveBeenCalledTimes(1);
    stopAllPlayback();
  });

  it('a part the user paused is still rewound when another part starts', () => {
    const a = handle();
    const b = handle();
    claimPlayback(a);
    a.pause(); // user taps pause: a keeps the claim (no release)
    claimPlayback(b);
    expect(a.stop).toHaveBeenCalledTimes(1);
    expect(currentPlayback()).toBe(b);
    stopAllPlayback();
  });

  it('a player that was already released cannot crash the next play', () => {
    const dead = { pause: () => { throw new Error('Cannot use shared object that was already released'); }, stop: () => { throw new Error('released'); } };
    claimPlayback(dead);
    const b = handle();
    expect(() => claimPlayback(b)).not.toThrow();
    expect(currentPlayback()).toBe(b);
    claimPlayback(dead);
    expect(() => stopAllPlayback()).not.toThrow();
    expect(currentPlayback()).toBeNull();
  });
});

import { audioModeChanged, ensurePlaybackMode, serial } from '../src/platform/playback';

describe('rapid switching between parts', () => {
  const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it('native steps run strictly in tap order, even when earlier ones are slower', async () => {
    const log: string[] = [];
    // tap 1 → 2 → 3 → 1 quickly; each "stop old" is slow, each "play new" is fast
    const taps = [1, 2, 3, 1];
    let prev: number | null = null;
    const all: Promise<void>[] = [];
    for (const t of taps) {
      const old = prev;
      if (old != null) all.push(serial(async () => { await tick(15); log.push(`stop ${old}`); }));
      all.push(serial(async () => { await tick(1); log.push(`play ${t}`); }));
      prev = t;
    }
    await Promise.all(all);
    expect(log).toEqual(['play 1', 'stop 1', 'play 2', 'stop 2', 'play 3', 'stop 3', 'play 1']);
    // the last thing that happens is the part the user tapped last starting
    expect(log[log.length - 1]).toBe('play 1');
  });

  it('a failing step does not block the ones after it', async () => {
    const log: string[] = [];
    serial(() => { throw new Error('native player gone'); });
    await serial(() => log.push('next play'));
    expect(log).toEqual(['next play']);
  });

  it('the audio session is set once, not on every tap (it could silence the new part)', async () => {
    audioModeChanged();
    const apply = vi.fn(async () => {});
    for (let i = 0; i < 5; i++) await ensurePlaybackMode(apply);
    expect(apply).toHaveBeenCalledTimes(1);
    audioModeChanged(); // after recording, it must be set again
    await ensurePlaybackMode(apply);
    expect(apply).toHaveBeenCalledTimes(2);
  });

  it('ten quick taps leave exactly one owner: the last one', () => {
    const hs = Array.from({ length: 3 }, () => ({ pause: vi.fn(), stop: vi.fn() }));
    for (let i = 0; i < 10; i++) claimPlayback(hs[i % 3]);
    expect(currentPlayback()).toBe(hs[9 % 3]);
    stopAllPlayback();
  });
});
