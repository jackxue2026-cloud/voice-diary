import { isValidDayKey } from './dates';
import { isPeaks } from './peaks';
import { isMood, isRole, type Recording } from './model';

/**
 * The portable JSON shape of a recording. Used for the per-recording sidecar file
 * next to the audio and for backup manifests. Field names are stable forever.
 */
export interface RecordingJSON {
  id: string;
  day: string;
  role: string;
  createdAt: string; // ISO 8601 UTC
  timeZone: string;
  utcOffsetMinutes: number;
  durationMs: number;
  bytes: number;
  segments: string[];
  mood: number | null;
  moodWord: string | null;
  place: { name: string | null; lat: number | null; lon: number | null } | null;
  removedAt: string | null;
  updatedAt: string;
  peaks?: string | null;
}

export function toJSON(r: Recording): RecordingJSON {
  return {
    id: r.id,
    day: r.day,
    role: r.role,
    createdAt: new Date(r.createdAt).toISOString(),
    timeZone: r.timeZone,
    utcOffsetMinutes: r.utcOffset,
    durationMs: r.durationMs,
    bytes: r.bytes,
    segments: r.segments,
    mood: r.mood,
    moodWord: r.moodWord,
    place: r.place,
    removedAt: r.removedAt == null ? null : new Date(r.removedAt).toISOString(),
    updatedAt: new Date(r.updatedAt).toISOString(),
    peaks: r.peaks ?? null,
  };
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStrOrNull = (v: unknown): v is string | null => v === null || typeof v === 'string';
const numOrNull = (v: unknown) => (isNum(v) ? v : null);

/** A safe relative path inside the diary root: no absolute paths, no "..". */
export function isSafeRelativePath(p: unknown): p is string {
  if (typeof p !== 'string' || p.length === 0 || p.length > 300) return false;
  if (p.startsWith('/') || p.includes('\\') || p.includes('\0')) return false;
  return p.split('/').every((s) => s.length > 0 && s !== '.' && s !== '..');
}

export class InvalidRecordError extends Error {}

/** Parse and validate untrusted JSON (from disk or a backup). Throws InvalidRecordError. */
export function fromJSON(raw: unknown): Recording {
  const o = raw as Record<string, unknown>;
  const fail = (why: string): never => {
    throw new InvalidRecordError(why);
  };
  if (!o || typeof o !== 'object') fail('not an object');
  if (typeof o.id !== 'string' || !/^[A-Za-z0-9_-]{6,64}$/.test(o.id)) fail('bad id');
  if (!isValidDayKey(o.day)) fail('bad day');
  if (!isRole(o.role)) fail('bad role');
  const createdAt = Date.parse(String(o.createdAt));
  if (!Number.isFinite(createdAt)) fail('bad createdAt');
  if (typeof o.timeZone !== 'string') fail('bad timeZone');
  if (!isNum(o.utcOffsetMinutes)) fail('bad utcOffset');
  if (!isNum(o.durationMs) || (o.durationMs as number) < 0) fail('bad duration');
  if (!Array.isArray(o.segments) || o.segments.length === 0 || !o.segments.every(isSafeRelativePath)) fail('bad segments');
  if (!(o.mood === null || o.mood === undefined || isMood(o.mood))) fail('bad mood');
  if (!isStrOrNull(o.moodWord ?? null)) fail('bad moodWord');
  let place: Recording['place'] = null;
  if (o.place && typeof o.place === 'object') {
    const p = o.place as Record<string, unknown>;
    place = { name: isStrOrNull(p.name ?? null) ? ((p.name as string) ?? null) : null, lat: numOrNull(p.lat), lon: numOrNull(p.lon) };
    if (place.name === null && place.lat === null) place = null;
  }
  const removedAt = o.removedAt ? Date.parse(String(o.removedAt)) : null;
  const updatedAt = Date.parse(String(o.updatedAt ?? o.createdAt));
  return {
    id: o.id as string,
    day: o.day as string,
    role: o.role as Recording['role'],
    createdAt,
    timeZone: o.timeZone as string,
    utcOffset: o.utcOffsetMinutes as number,
    durationMs: o.durationMs as number,
    bytes: isNum(o.bytes) ? (o.bytes as number) : 0,
    segments: o.segments as string[],
    mood: isMood(o.mood) ? o.mood : null,
    moodWord: ((o.moodWord as string | null | undefined) ?? null)?.slice(0, 40) ?? null,
    place,
    peaks: isPeaks(o.peaks) ? o.peaks : null,
    removedAt: removedAt != null && Number.isFinite(removedAt) ? removedAt : null,
    updatedAt: Number.isFinite(updatedAt) ? updatedAt : createdAt,
  };
}
