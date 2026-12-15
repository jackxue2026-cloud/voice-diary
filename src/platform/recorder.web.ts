// Web preview only: simulates recording so the screens can be reviewed in a browser.
import { useEffect, useRef, useState } from 'react';
import type { DiaryFS } from '../core/library';
import { dayKeyAt } from '../core/dates';
import type { Recording } from '../core/model';
import type { Repo } from '../core/repo';
export const LOW_WARN_BYTES = 0;
export async function ensureMic() {
  return 'granted' as const;
}
export async function recoverInflight() {
  return 0;
}
export function useDiaryRecorder(_fs: DiaryFS, repo: Repo, onChanged: () => void) {
  const [status, setStatus] = useState<'idle' | 'recording' | 'paused' | 'finishing' | 'starting'>('idle');
  const [elapsedMs, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const t0 = useRef(0);
  useEffect(() => {
    if (status !== 'recording') return;
    const id = setInterval(() => {
      setElapsed(Date.now() - t0.current);
      const t = Date.now() / 1000;
      const word = Math.max(0, Math.sin(t * 7) * 0.6 + Math.sin(t * 2.3) * 0.3);
      const pause = Math.sin(t * 0.9) > 0.75 ? 0.05 : 1;
      setLevel(Math.min(1, word * pause + Math.random() * 0.15));
    }, 120);
    return () => clearInterval(id);
  }, [status]);
  return {
    status,
    elapsedMs,
    level,
    interrupted: false,
    stoppedForSpace: false,
    start: async () => {
      t0.current = Date.now() - 12000;
      setStatus('recording');
      return 'ok' as const;
    },
    pause: async () => setStatus('paused'),
    resume: async () => setStatus('recording'),
    cancel: async () => setStatus('idle'),
    finish: async (): Promise<Recording | null | 'too-short'> => {
      const id = `web${Date.now()}`;
      repo.addAsMain({ id, day: dayKeyAt(new Date()), createdAt: Date.now(), timeZone: 'Asia/Taipei', utcOffset: 480, durationMs: Math.max(elapsedMs, 83000), bytes: 1, segments: [`w/${id}.m4a`], mood: null, moodWord: null, place: null });
      setStatus('idle');
      onChanged();
      return repo.get(id);
    },
  };
}
