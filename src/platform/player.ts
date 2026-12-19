import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { File } from 'expo-file-system';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Recording } from '../core/model';
import { diaryRoot } from './expoFS';
import { claimPlayback, releasePlayback, type PlaybackHandle } from './playback';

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
  const total = recs.reduce((n, r) => n + r.durationMs, 0);
  // Stable handle so another player (or the recorder) can pause this one.
  const handle = useRef<PlaybackHandle>({ pause: () => {} }).current;
  handle.pause = () => {
    wantPlay.current = false;
    player.pause();
  };
  // Someone else started playing: rewind to the very beginning so no stale progress is left.
  handle.stop = () => {
    wantPlay.current = false;
    player.pause();
    setIndex(0);
    if (uris.length > 1) player.replace({ uri: uris[0] });
    else player.seekTo(0).catch(() => {});
  };

  // Segment boundaries: use stored durations split evenly when unknown, refined as segments load.
  useEffect(() => {
    segDur.current = parts.map((p) => p.ms);
    setIndex(0);
    wantPlay.current = false;
    if (uris[0]) player.replace({ uri: uris[0] });
  }, [uris.join('|')]);

  useEffect(() => {
    if (status.isLoaded && status.duration > 0) segDur.current[index] = status.duration * 1000;
  }, [status.isLoaded, status.duration, index]);

  const offsetOf = (i: number) => segDur.current.slice(0, i).reduce((a, b) => a + b, 0);

  // Advance to the next segment when one ends.
  useEffect(() => {
    if (!status.didJustFinish) return;
    if (index < uris.length - 1) {
      const next = index + 1;
      setIndex(next);
      player.replace({ uri: uris[next] });
      player.setPlaybackRate(rate);
      if (wantPlay.current) {
        claimPlayback(handle);
        player.play();
      }
    } else {
      wantPlay.current = false;
      releasePlayback(handle);
      setIndex(0);
      if (uris.length > 1) player.replace({ uri: uris[0] });
      else player.seekTo(0).catch(() => {});
      onEnded.current?.();
    }
  }, [status.didJustFinish]);

  // Stop when the screen goes away, so audio never keeps playing with no visible control.
  useEffect(
    () => () => {
      handle.pause();
      releasePlayback(handle);
    },
    [player],
  );

  const play = useCallback(async () => {
    claimPlayback(handle);
    wantPlay.current = true;
    await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, interruptionMode: 'doNotMix', shouldPlayInBackground: true }).catch(() => {});
    // Another player may have claimed playback while we awaited the audio mode.
    if (!wantPlay.current) return;
    player.setPlaybackRate(rate);
    player.play();
  }, [player, rate]);

  const pause = useCallback(() => {
    handle.pause();
    releasePlayback(handle);
  }, [player]);

  const seek = useCallback(
    async (ms: number) => {
      let i = 0;
      while (i < uris.length - 1 && ms >= offsetOf(i + 1)) i++;
      const within = Math.max(0, ms - offsetOf(i)) / 1000;
      if (i !== index) {
        setIndex(i);
        player.replace({ uri: uris[i] });
      }
      await player.seekTo(within).catch(() => {});
    },
    [uris, index, player],
  );

  const setRate = useCallback(
    (r: number) => {
      setRateState(r);
      player.setPlaybackRate(r);
    },
    [player],
  );

  const cycleRate = useCallback(() => {
    const next = rate === 1 ? 1.5 : rate === 1.5 ? 0.75 : 1;
    setRateState(next);
    player.setPlaybackRate(next);
  }, [rate, player]);

  const position = offsetOf(index) + (status.currentTime || 0) * 1000;
  const duration = Math.max(total, segDur.current.reduce((a, b) => a + b, 0));

  return {
    playing: status.playing,
    position: Math.min(position, duration),
    duration,
    rate,
    missing,
    play,
    pause,
    toggle: () => (status.playing || wantPlay.current ? pause() : play()),
    seek,
    skip: (deltaMs: number) => seek(Math.max(0, Math.min(Math.min(position, duration) + deltaMs, duration - 50))),
    cycleRate,
    setRate,
  };
}
