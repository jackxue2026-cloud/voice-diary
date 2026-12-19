import type { DayKey } from './dates';

/**
 * main     – one of the day's recordings (up to MAX_PER_DAY per day, played in order)
 * alt      – an extra version kept on purpose (e.g. restored from a backup that disagreed)
 * replaced – superseded by a re-recording; kept for 30 days, can be swapped back
 * deleted  – in "Recently deleted"; kept for 30 days
 */
export type Role = 'main' | 'alt' | 'replaced' | 'deleted';

export type Mood = 1 | 2 | 3 | 4 | 5;
export const MOODS: Mood[] = [1, 2, 3, 4, 5];

export interface Place {
  name: string | null; // human readable, e.g. "大安区, 台北市"
  lat: number | null;
  lon: number | null;
}

export interface Recording {
  id: string;
  day: DayKey;
  role: Role;
  createdAt: number; // epoch ms (UTC)
  timeZone: string; // IANA zone where it was recorded
  utcOffset: number; // minutes, at recording time
  durationMs: number;
  bytes: number;
  /** Audio files relative to the diary root, in playback order. */
  segments: string[];
  mood: Mood | null;
  moodWord: string | null;
  place: Place | null;
  /** Loudness outline for drawing the waveform (see core/peaks). Null for old recordings. */
  peaks: string | null;
  removedAt: number | null;
  updatedAt: number;
}

/** A day holds up to this many recordings; together they are the day's voice. */
export const MAX_PER_DAY = 3;

export const RETENTION_DAYS = 30;
export const RETENTION_MS = RETENTION_DAYS * 24 * 60 * 60 * 1000;

export function isMood(v: unknown): v is Mood {
  return v === 1 || v === 2 || v === 3 || v === 4 || v === 5;
}

export const ROLES: Role[] = ['main', 'alt', 'replaced', 'deleted'];
export function isRole(v: unknown): v is Role {
  return typeof v === 'string' && (ROLES as string[]).includes(v);
}
