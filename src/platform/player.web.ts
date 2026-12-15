// Web preview only.
import { useState } from 'react';
import type { Recording } from '../core/model';
export function useRecordingPlayer(rec: Recording | null) {
  const [playing, setPlaying] = useState(false);
  const d = rec?.durationMs ?? 0;
  return { playing, position: d * 0.32, duration: d, rate: 1, missing: false, play() { setPlaying(true); }, pause() { setPlaying(false); }, toggle: () => setPlaying((p) => !p), seek: async () => {}, cycleRate() {} };
}
