// Web preview only: a fake clock so the player UI can be reviewed in a browser.
import { useEffect, useRef, useState } from 'react';
import { claimPlayback, releasePlayback } from './playback';
import type { Recording } from '../core/model';
export function useRecordingPlayer(input: Recording | Recording[] | null, opts?: { onEnded?(): void }) {
  const onEnded = useRef(opts?.onEnded);
  onEnded.current = opts?.onEnded;
  const recs = input == null ? [] : Array.isArray(input) ? input : [input];
  const d = recs.reduce((n, r) => n + r.durationMs, 0);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  useEffect(() => setPos(0), [d]);
  const handle = useRef({ pause: () => setPlaying(false), stop: () => (setPlaying(false), setPos(0)) }).current;
  useEffect(() => () => releasePlayback(handle), []);
  const play = () => {
    claimPlayback(handle);
    setPlaying(true);
  };
  // A paused part stays the "active" one, so starting any other part rewinds it and clears its red.
  const pause = () => setPlaying(false);
  const [rate, setRate] = useState(1);
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setPos((p) => (p + 100 * rate >= d ? (setPlaying(false), releasePlayback(handle), setTimeout(() => onEnded.current?.(), 0), 0) : p + 100 * rate)), 100);
    return () => clearInterval(id);
  }, [playing, rate, d]);
  const seek = async (ms: number) => {
    claimPlayback(handle);
    setPos(Math.max(0, Math.min(d, ms)));
  };
  return {
    playing,
    position: pos,
    duration: d,
    rate,
    missing: false,
    play,
    pause,
    toggle: () => (playing ? pause() : play()),
    seek,
    skip: (delta: number) => seek(pos + delta),
    setRate,
    cycleRate: () => setRate((r) => (r === 1 ? 1.5 : r === 1.5 ? 0.75 : 1)),
  };
}
