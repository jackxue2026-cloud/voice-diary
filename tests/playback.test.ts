import { describe, expect, it, vi } from 'vitest';
import { claimPlayback, currentPlayback, releasePlayback, stopAllPlayback } from '../src/platform/playback';

const handle = () => ({ pause: vi.fn() });

describe('one thing plays at a time', () => {
  it('starting a second clip pauses the first', () => {
    const a = handle();
    const b = handle();
    claimPlayback(a);
    claimPlayback(b);
    expect(a.pause).toHaveBeenCalledTimes(1);
    expect(b.pause).not.toHaveBeenCalled();
    expect(currentPlayback()).toBe(b);
    stopAllPlayback();
  });

  it('switching back and forth always leaves exactly one playing', () => {
    const a = handle();
    const b = handle();
    claimPlayback(a);
    claimPlayback(b);
    claimPlayback(a);
    expect(b.pause).toHaveBeenCalledTimes(1);
    expect(a.pause).toHaveBeenCalledTimes(1);
    expect(currentPlayback()).toBe(a);
    stopAllPlayback();
  });

  it('replaying the same clip does not pause itself', () => {
    const a = handle();
    claimPlayback(a);
    claimPlayback(a);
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
    expect(a.pause).toHaveBeenCalledTimes(1);
    expect(currentPlayback()).toBeNull();
  });
});
