// Web preview only: a fake clock so the player UI can be reviewed in a browser.
import { useEffect, useState } from 'react';
import type { Recording } from '../core/model';
export function useRecordingPlayer(input: Recording | Recording[] | null) {
  const recs = input == null ? [] : Array.isArray(input) ? input : [input];
  const d = recs.reduce((n, r) => n + r.durationMs, 0);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(d * 0.38);
  useEffect(() => setPos(d * 0.38), [d]);
  const [rate, setRate] = useState(1);
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setPos((p) => (p + 100 * rate >= d ? (setPlaying(false), 0) : p + 100 * rate)), 100);
    return () => clearInterval(id);
  }, [playing, rate, d]);
  const seek = async (ms: number) => setPos(Math.max(0, Math.min(d, ms)));
  return {
    playing,
    position: pos,
    duration: d,
    rate,
    missing: false,
    play: () => setPlaying(true),
    pause: () => setPlaying(false),
    toggle: () => setPlaying((p) => !p),
    seek,
    skip: (delta: number) => seek(pos + delta),
    cycleRate: () => setRate((r) => (r === 1 ? 1.5 : r === 1.5 ? 0.75 : 1)),
  };
}
