import type { Recording } from '../../src/core/model';

let seq = 0;
export function rec(day: string, extra: Partial<Recording> = {}): Omit<Recording, 'role' | 'removedAt' | 'updatedAt' | 'peaks'> & { peaks?: string | null } {
  const id = `rec${String(++seq).padStart(6, '0')}`;
  return {
    id,
    day,
    createdAt: Date.parse(`${day}T12:00:00Z`),
    timeZone: 'Asia/Taipei',
    utcOffset: 480,
    durationMs: 60000,
    bytes: 1000,
    segments: [`x/${id}.m4a`],
    mood: null,
    moodWord: null,
    place: null,
    ...extra,
  };
}

