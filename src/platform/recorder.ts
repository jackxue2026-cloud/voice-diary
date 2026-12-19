import {
  AudioModule,
  createAudioPlayer,
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  type RecordingOptions,
} from 'expo-audio';
import { audioModeChanged } from './playback';
import { File, Paths } from 'expo-file-system';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { recordingDay, utcOffsetMinutes } from '../core/dates';
import { segmentPath, writeSidecars, type DiaryFS } from '../core/library';
import { encodePeaks } from '../core/peaks';
import type { Recording } from '../core/model';
import type { Repo } from '../core/repo';
import { diaryRoot, ensureDir, inflightDir, recorderDir, unrecoverableDir } from './expoFS';
import { newId } from './ids';

export const RECORDING_OPTIONS: RecordingOptions = {
  extension: '.m4a',
  sampleRate: 44100,
  numberOfChannels: 1,
  bitRate: 64000,
  isMeteringEnabled: true,
  directory: 'document',
  android: { outputFormat: 'mpeg4', audioEncoder: 'aac' },
  ios: {
    outputFormat: 'aac ',
    audioQuality: 96,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: { mimeType: 'audio/webm', bitsPerSecond: 64000 },
};

/** A segment is closed (finalized on disk) every 10 minutes, so a crash can lose at most that much. */
export const SEGMENT_MAX_MS = 10 * 60 * 1000;
/** Shorter than this is almost certainly an accidental tap. */
export const MIN_RECORDING_MS = 1000;
/** Below this we refuse to start; below STOP_BYTES we stop and save. */
export const MIN_START_BYTES = 30 * 1024 * 1024;
export const LOW_WARN_BYTES = 300 * 1024 * 1024;
const STOP_BYTES = 8 * 1024 * 1024;

interface InflightSegment {
  name: string; // file name inside recorderDir
  durationMs: number; // 0 until closed
}
interface Inflight {
  id: string;
  day: string;
  createdAt: number;
  timeZone: string;
  utcOffset: number;
  segments: InflightSegment[];
}

function deviceTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function inflightFile(id: string) {
  return new File(inflightDir(), `${id}.json`);
}
function writeInflight(s: Inflight) {
  ensureDir(inflightDir());
  const f = inflightFile(s.id);
  const tmp = new File(inflightDir(), `${s.id}.json.tmp`);
  if (tmp.exists) tmp.delete();
  tmp.create();
  tmp.write(JSON.stringify(s));
  tmp.move(f, { overwrite: true });
}
function clearInflight(id: string) {
  const f = inflightFile(id);
  if (f.exists) f.delete();
}
function rawFile(name: string) {
  return new File(recorderDir(), name);
}

/** Move closed segments into the diary and save the recording as the day's main one. */
async function commit(s: Inflight, fs: DiaryFS, repo: Repo, place: Recording['place'] = null, peaks: string | null = null): Promise<Recording | null> {
  const usable = s.segments.filter((g) => rawFile(g.name).exists && (rawFile(g.name).size ?? 0) > 0);
  if (!usable.length) return null;
  const segments: string[] = [];
  let bytes = 0;
  usable.forEach((g, i) => {
    const rel = segmentPath(s.day, s.id, i);
    const src = rawFile(g.name);
    bytes += src.size ?? 0;
    const dest = new File(diaryRoot(), rel);
    ensureDir(dest.parentDirectory);
    src.move(dest, { overwrite: true });
    segments.push(rel);
  });
  const changed = repo.addAsMain({
    id: s.id,
    day: s.day,
    createdAt: s.createdAt,
    timeZone: s.timeZone,
    utcOffset: s.utcOffset,
    durationMs: usable.reduce((n, g) => n + g.durationMs, 0),
    bytes,
    segments,
    mood: null,
    moodWord: null,
    place,
    peaks,
  });
  await writeSidecars(fs, changed);
  clearInflight(s.id);
  return repo.get(s.id);
}

/** Ask the system how long an audio file really is (used for crash recovery). */
export function probeDurationMs(uri: string, timeoutMs = 4000): Promise<number> {
  return new Promise((resolve) => {
    const p = createAudioPlayer({ uri });
    let done = false;
    const finish = (v: number) => {
      if (done) return;
      done = true;
      sub.remove();
      p.remove();
      resolve(v);
    };
    const sub = p.addListener('playbackStatusUpdate', (st) => {
      if (st.isLoaded && st.duration > 0) finish(Math.round(st.duration * 1000));
    });
    setTimeout(() => finish(p.isLoaded && p.duration > 0 ? Math.round(p.duration * 1000) : 0), timeoutMs);
  });
}

/**
 * On launch: anything left in Inflight/ is a recording the app didn't get to finish
 * (crash, force-quit, phone died). Save whatever audio is playable; move the rest aside.
 */
export async function recoverInflight(fs: DiaryFS, repo: Repo): Promise<number> {
  const dir = inflightDir();
  if (!dir.exists) return 0;
  let recovered = 0;
  for (const entry of dir.list()) {
    if (!(entry instanceof File) || !entry.name.endsWith('.json')) continue;
    let s: Inflight;
    try {
      s = JSON.parse(await entry.text());
    } catch {
      entry.delete();
      continue;
    }
    if (repo.get(s.id)) {
      clearInflight(s.id); // already committed before the crash
      continue;
    }
    const kept: InflightSegment[] = [];
    for (const g of s.segments) {
      const f = rawFile(g.name);
      if (!f.exists || (f.size ?? 0) === 0) continue;
      const ms = g.durationMs || (await probeDurationMs(f.uri));
      if (ms > 0) kept.push({ ...g, durationMs: ms });
      else {
        ensureDir(unrecoverableDir());
        f.move(new File(unrecoverableDir(), g.name), { overwrite: true });
      }
    }
    const saved = await commit({ ...s, segments: kept }, fs, repo);
    if (saved) recovered++;
    clearInflight(s.id);
  }
  return recovered;
}

export type RecorderStatus = 'idle' | 'starting' | 'recording' | 'paused' | 'finishing';
export type StartResult = 'ok' | 'denied' | 'nospace' | 'error';

export function useDiaryRecorder(fs: DiaryFS, repo: Repo, onChanged: () => void) {
  const recorder = useAudioRecorder(RECORDING_OPTIONS);
  const [status, setStatus] = useState<RecorderStatus>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [level, setLevel] = useState(0);
  const [interrupted, setInterrupted] = useState(false);
  const [stoppedForSpace, setStoppedForSpace] = useState(false);
  const session = useRef<Inflight | null>(null);
  const closedMs = useRef(0); // duration of closed segments
  const statusRef = useRef<RecorderStatus>('idle');
  const busy = useRef(false);
  const levels = useRef<number[]>([]);

  const set = (s: RecorderStatus) => {
    statusRef.current = s;
    setStatus(s);
  };

  const openSegment = useCallback(async () => {
    const s = session.current!;
    const name = `${s.id}_${s.segments.length + 1}`;
    await recorder.prepareToRecordAsync({ ...RECORDING_OPTIONS, fileName: name });
    s.segments.push({ name: `${name}.m4a`, durationMs: 0 });
    writeInflight(s);
    recorder.record();
  }, [recorder]);

  /** Finalize the current segment on disk. Safe to call when not recording. */
  const closeSegment = useCallback(async () => {
    const s = session.current;
    if (!s) return;
    const st = recorder.getStatus();
    const ms = st.durationMillis || 0;
    try {
      await recorder.stop();
    } catch {
      // already stopped by the system (e.g. interruption); the file is still finalized
    }
    const last = s.segments[s.segments.length - 1];
    if (last && last.durationMs === 0) {
      let dur = ms;
      // After a system interruption the recorder may report 0; ask the file itself.
      const f = rawFile(last.name);
      if (dur === 0 && f.exists && (f.size ?? 0) > 4096) dur = await probeDurationMs(f.uri);
      last.durationMs = dur;
      closedMs.current += dur;
      writeInflight(s);
    }
  }, [recorder]);

  const start = useCallback(
    async (countAsYesterday: boolean): Promise<StartResult> => {
      if (busy.current || statusRef.current !== 'idle') return 'error';
      busy.current = true;
      try {
        let perm = await getRecordingPermissionsAsync();
        if (!perm.granted && perm.canAskAgain) perm = await requestRecordingPermissionsAsync();
        if (!perm.granted) return 'denied';
        if (Paths.availableDiskSpace < MIN_START_BYTES) return 'nospace';
        set('starting');
        audioModeChanged();
        await setAudioModeAsync({
          allowsRecording: true,
          playsInSilentMode: true,
          allowsBackgroundRecording: true,
          interruptionMode: 'doNotMix',
        });
        ensureDir(recorderDir());
        const now = new Date();
        const tz = deviceTimeZone();
        levels.current = [];
        session.current = {
          id: newId(),
          day: recordingDay(now, undefined, countAsYesterday),
          createdAt: now.getTime(),
          timeZone: tz,
          utcOffset: utcOffsetMinutes(now),
          segments: [],
        };
        closedMs.current = 0;
        setElapsedMs(0);
        setInterrupted(false);
        setStoppedForSpace(false);
        await openSegment();
        activateKeepAwakeAsync('recording').catch(() => {});
        set('recording');
        return 'ok';
      } catch {
        set('idle');
        session.current = null;
        return 'error';
      } finally {
        busy.current = false;
      }
    },
    [openSegment],
  );

  const pause = useCallback(async () => {
    if (busy.current || statusRef.current !== 'recording') return;
    busy.current = true;
    try {
      await closeSegment();
      set('paused');
    } finally {
      busy.current = false;
    }
  }, [closeSegment]);

  const resume = useCallback(async () => {
    if (busy.current || statusRef.current !== 'paused') return;
    if (Paths.availableDiskSpace < MIN_START_BYTES) {
      setStoppedForSpace(true);
      return;
    }
    busy.current = true;
    try {
      setInterrupted(false);
      audioModeChanged();
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, allowsBackgroundRecording: true, interruptionMode: 'doNotMix' });
      await openSegment();
      set('recording');
    } finally {
      busy.current = false;
    }
  }, [openSegment]);

  const endAudioSession = async () => {
    deactivateKeepAwake('recording');
    audioModeChanged();
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, allowsBackgroundRecording: false }).catch(() => {});
  };

  /** Stop and save. Returns null if nothing worth keeping was recorded. */
  const finish = useCallback(async (): Promise<Recording | null | 'too-short'> => {
    if (!session.current || statusRef.current === 'finishing') return null;
    while (busy.current) await new Promise((r) => setTimeout(r, 50));
    busy.current = true;
    set('finishing');
    try {
      if (recorder.isRecording || session.current.segments.some((g) => g.durationMs === 0)) await closeSegment();
      await endAudioSession();
      const s = session.current;
      const total = s.segments.reduce((n, g) => n + g.durationMs, 0);
      const bytes = s.segments.reduce((n, g) => n + (rawFile(g.name).exists ? rawFile(g.name).size ?? 0 : 0), 0);
      // Only treat as an accidental tap if both the clock and the file agree it's tiny.
      if (total < MIN_RECORDING_MS && bytes < 24 * 1024) {
        discardFiles(s);
        return 'too-short';
      }
      const saved = await commit(s, fs, repo, null, encodePeaks(levels.current));
      onChanged();
      return saved;
    } finally {
      session.current = null;
      busy.current = false;
      set('idle');
    }
  }, [closeSegment, fs, repo, onChanged, recorder]);

  const discardFiles = (s: Inflight) => {
    for (const g of s.segments) {
      const f = rawFile(g.name);
      if (f.exists) f.delete();
    }
    clearInflight(s.id);
  };

  const cancel = useCallback(async () => {
    if (!session.current) return;
    while (busy.current) await new Promise((r) => setTimeout(r, 50));
    busy.current = true;
    try {
      await closeSegment();
      await endAudioSession();
      discardFiles(session.current);
    } finally {
      session.current = null;
      busy.current = false;
      set('idle');
    }
  }, [closeSegment]);

  // Poll the recorder: elapsed time, level, interruptions, segment rotation, disk space.
  useEffect(() => {
    if (status !== 'recording') {
      setLevel(0);
      return;
    }
    let notRecordingSince = 0;
    let tick = 0;
    const id = setInterval(async () => {
      if (busy.current || statusRef.current !== 'recording') return;
      const st = recorder.getStatus();
      const cur = st.durationMillis || 0;
      setElapsedMs(closedMs.current + cur);
      // metering is dBFS (-160..0). Speech sits around -45..-10; map that range to 0..1.
      const db = typeof st.metering === 'number' ? st.metering : -160;
      const lv = Math.max(0, Math.min(1, (db + 52) / 44));
      setLevel(lv);
      if (st.isRecording) levels.current.push(lv);

      if (!st.isRecording) {
        // The system stopped us (phone call, Siri, another app took the mic, media services reset).
        notRecordingSince ||= Date.now();
        if (Date.now() - notRecordingSince > 800) {
          busy.current = true;
          try {
            await closeSegment();
            setInterrupted(true);
            set('paused');
          } finally {
            busy.current = false;
          }
        }
        return;
      }
      notRecordingSince = 0;

      if (cur >= SEGMENT_MAX_MS) {
        busy.current = true;
        try {
          await closeSegment();
          await openSegment();
        } finally {
          busy.current = false;
        }
      }
      if (++tick % 40 === 0 && Paths.availableDiskSpace < STOP_BYTES) {
        busy.current = true;
        try {
          await closeSegment();
          setStoppedForSpace(true);
          set('paused');
        } finally {
          busy.current = false;
        }
      }
    }, 100);
    return () => clearInterval(id);
  }, [status, recorder, closeSegment, openSegment]);

  // If the app is being put away while paused, there's nothing open: all segments are already safe on disk.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && statusRef.current === 'recording' && !recorder.getStatus().isRecording) {
        setInterrupted(true);
      }
    });
    return () => sub.remove();
  }, [recorder]);

  return { status, elapsedMs, level, interrupted, stoppedForSpace, start, pause, resume, finish, cancel };
}

export function micPermissionStatus() {
  return getRecordingPermissionsAsync();
}

/**
 * Make sure the mic is allowed before a press-and-hold starts. If the system has to ask,
 * the prompt interrupts the hold, so the caller should ask the person to press again.
 */
export async function ensureMic(): Promise<'granted' | 'asked' | 'denied'> {
  const now = await getRecordingPermissionsAsync();
  if (now.granted) return 'granted';
  if (!now.canAskAgain) return 'denied';
  const after = await requestRecordingPermissionsAsync();
  return after.granted ? 'asked' : 'denied';
}

export { AudioModule };
