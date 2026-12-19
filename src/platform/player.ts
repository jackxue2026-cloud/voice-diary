import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { File } from 'expo-file-system';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Recording } from '../core/model';
import { diaryRoot } from './expoFS';
import { claimPlayback, ensurePlaybackMode, releasePlayback, serial, type PlaybackHandle } from './playback';

/**
 * Plays a recording made of one or more segments as if it were a single track.
 * Only one recording plays at a time across the app.
 */
export function useRecordingPlayer(input: Recording | Recording[] | null, opts?: { onEnded?(): void }) {
  const onEnded = useRef(opts?.onEnded);
  onEnded.current = opts?.onEnded;
  const recs = input == null ? [] : Array.isArray(input) ? input : [input];
  const key = recs.map((r) => r.id + ':' + r.segments.join('|')).join(',');
  // Every audio file of every recording, in order, with an estimated length (refined once loaded).
  const parts = useMemo(
    () => recs.flatMap((r) => r.segments.map((s) => ({ uri: new File(diaryRoot(), s).uri, ms: r.durationMs / r.segments.length }))),
    [key],
  );
  const uris = useMemo(() => parts.map((p) => p.uri), [parts]);
  const missing = useMemo(() => recs.some((r) => r.segments.some((s) => !new File(diaryRoot(), s).exists)), [key]);
  const player = useAudioPlayer(uris[0] ? { uri: uris[0] } : null, { updateInterval: 100 });
  const status = useAudioPlayerStatus(player);
  const [index, setIndex] = useState(0);
  const [rate, setRateState] = useState(1);
  const segDur = useRef<number[]>([]);
  const wantPlay = useRef(false);
  // What the UI shows. Native status lags ~100–300 ms behind play/pause/seek, which made buttons
  // flicker and stale progress linger; so the UI follows our intent, and status only corrects it.
  const [intent, setIntentState] = useState(false);
  const intentAt = useRef(0);
  const setIntent = (on: boolean) => {
    intentAt.current = Date.now();
    setIntentState(on);
  };
  // Parked = rewound to the start and idle; position reads 0 even before native status catches up.
  const [parked, setParked] = useState(true);
  const total = recs.reduce((n, r) => n + r.durationMs, 0);
  // Set to false on unmount. expo-audio releases the native player in its own cleanup, which runs
  // BEFORE ours; touching a released player throws and crashed the app when leaving a screen.
  const alive = useRef(true);
  const safe = (fn: () => unknown) => {
    if (!alive.current) return;
    try {
      const r = fn();
      if (r && typeof (r as Promise<unknown>).catch === 'function') (r as Promise<unknown>).catch(() => {});
    } catch {
      // the native player is gone; nothing to stop
    }
  };
  const safeGet = <T,>(fn: () => T): T | undefined => {
    if (!alive.current) return undefined;
    try {
      return fn();
    } catch {
      return undefined;
    }
  };
  // Stable handle so another player (or the recorder) can pause this one.
  const handle = useRef<PlaybackHandle>({ pause: () => {} }).current;
  handle.pause = () => {
    wantPlay.current = false;
    if (!alive.current) return;
    setIntent(false);
    serial(() => safe(() => player.pause()));
  };
  // Someone else started playing: rewind to the very beginning so no stale progress is left.
  handle.stop = () => {
    wantPlay.current = false;
    if (!alive.current) return;
    setIntent(false);
    setParked(true);
    setIndex(0);
    const first = uris[0];
    const many = uris.length > 1;
    serial(async () => {
      safe(() => player.pause());
      if (!alive.current) return;
      try {
        if (many) player.replace({ uri: first });
        else await player.seekTo(0);
      } catch {
        // released
      }
    });
  };

  // Segment boundaries: use stored durations split evenly when unknown, refined as segments load.
  useEffect(() => {
    segDur.current = parts.map((p) => p.ms);
    setIndex(0);
    wantPlay.current = false;
    setIntent(false);
    setParked(true);
    if (uris[0]) safe(() => player.replace({ uri: uris[0] }));
  }, [uris.join('|')]);

  useEffect(() => {
    if (status.isLoaded && status.duration > 0) segDur.current[index] = status.duration * 1000;
  }, [status.isLoaded, status.duration, index]);

  // Paused from outside (phone call, headphones unplugged, another app): follow the system. Only a
  // real playing → stopped change counts; a part that is still loading is not "paused".
  const wasPlaying = useRef(false);
  useEffect(() => {
    const was = wasPlaying.current;
    wasPlaying.current = status.playing;
    if (was && !status.playing && intent && !status.didJustFinish && Date.now() - intentAt.current > 1200) {
      wantPlay.current = false;
      setIntent(false);
    }
  }, [status.playing]);

  const offsetOf = (i: number) => segDur.current.slice(0, i).reduce((a, b) => a + b, 0);

  // Advance to the next segment when one ends.
  useEffect(() => {
    if (!status.didJustFinish) return;
    if (index < uris.length - 1) {
      const next = index + 1;
      setIndex(next);
      safe(() => player.replace({ uri: uris[next] }));
      safe(() => player.setPlaybackRate(rate));
      if (wantPlay.current) {
        claimPlayback(handle);
        safe(() => player.play());
      }
    } else {
      wantPlay.current = false;
      setIntent(false);
      setParked(true);
      releasePlayback(handle);
      setIndex(0);
      if (uris.length > 1) safe(() => player.replace({ uri: uris[0] }));
      else safe(() => player.seekTo(0));
      onEnded.current?.();
    }
  }, [status.didJustFinish]);

  // Leaving the screen: give up the active slot and never touch the player again. (Releasing the
  // native player, which expo-audio does itself, already stops the sound.)
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      wantPlay.current = false;
      releasePlayback(handle);
    };
  }, []);

  const play = useCallback(() => {
    claimPlayback(handle); // the previous part's UI resets now; its native stop is queued first
    wantPlay.current = true;
    setIntent(true);
    setParked(false);
    const r = rate;
    return serial(async () => {
      if (!wantPlay.current || !alive.current) return; // switched away before our turn
      await ensurePlaybackMode(() =>
        setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, interruptionMode: 'doNotMix', shouldPlayInBackground: true }),
      ).catch(() => {});
      if (!wantPlay.current || !alive.current) return;
      safe(() => player.setPlaybackRate(r));
      safe(() => player.play());
      // play() can be dropped while the file is still loading; check once and retry (without
      // holding up the queue, so the next tap is not delayed).
      setTimeout(() => {
        if (wantPlay.current && alive.current && !safeGet(() => player.playing)) serial(() => wantPlay.current && safe(() => player.play()));
      }, 700);
    });
  }, [player, rate]);

  // A paused part stays the "active" one, so starting any other part rewinds it and clears its red.
  const pause = useCallback(() => {
    handle.pause();
  }, [player]);

  const seek = useCallback(
    async (ms: number) => {
      let i = 0;
      while (i < uris.length - 1 && ms >= offsetOf(i + 1)) i++;
      const within = Math.max(0, ms - offsetOf(i)) / 1000;
      // Scrubbing a part makes it the active one; any other part is rewound.
      claimPlayback(handle);
      setParked(false);
      const swap = i !== index;
      if (swap) setIndex(i);
      await serial(async () => {
        if (!alive.current) return;
        if (swap) {
          safe(() => player.replace({ uri: uris[i] }));
          if (wantPlay.current) safe(() => player.play());
        }
        try {
          await player.seekTo(within);
        } catch {
          // released
        }
      });
    },
    [uris, index, player],
  );

  const setRate = useCallback(
    (r: number) => {
      setRateState(r);
      safe(() => player.setPlaybackRate(r));
    },
    [player],
  );

  const cycleRate = useCallback(() => {
    const next = rate === 1 ? 1.5 : rate === 1.5 ? 0.75 : 1;
    setRateState(next);
    safe(() => player.setPlaybackRate(next));
  }, [rate, player]);

  const position = parked ? 0 : offsetOf(index) + (status.currentTime || 0) * 1000;
  const duration = Math.max(total, segDur.current.reduce((a, b) => a + b, 0));

  return {
    playing: intent,
    position: Math.min(position, duration),
    duration,
    rate,
    missing,
    play,
    pause,
    toggle: () => (intent ? pause() : play()),
    seek,
    skip: (deltaMs: number) => seek(Math.max(0, Math.min(Math.min(position, duration) + deltaMs, duration - 50))),
    cycleRate,
    setRate,
  };
}
