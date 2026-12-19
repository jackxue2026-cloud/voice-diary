import { describe, expect, it } from 'vitest';
import { encodePeaks, isPeaks, peaksFor, PEAK_BUCKETS } from '../src/core/peaks';
import { fromJSON, toJSON } from '../src/core/serialize';
import { Repo } from '../src/core/repo';
import { migrate } from '../src/core/sql';
import { nodeDriver } from './helpers/nodeDriver';
import { rec } from './helpers/rec';

describe('peaks', () => {
  it('encodes to fixed buckets taking the loudest sample', () => {
    const levels = Array.from({ length: 640 }, (_, i) => (i % 10 === 0 ? 1 : 0.1));
    const p = encodePeaks(levels)!;
    expect(p).toHaveLength(PEAK_BUCKETS);
    expect(p).toBe('z'.repeat(PEAK_BUCKETS));
    expect(isPeaks(p)).toBe(true);
  });
  it('short recordings keep one bucket per sample; empty gives null', () => {
    expect(encodePeaks([0, 1, 0.5])).toBe('0zi');
    expect(encodePeaks([])).toBeNull();
  });
  it('decodes to any width and falls back deterministically', () => {
    const v = peaksFor('0z', 'abc', 5);
    expect(v).toHaveLength(5);
    expect(v[4]).toBeCloseTo(1);
    expect(peaksFor(null, 'abcdef', 40)).toEqual(peaksFor(null, 'abcdef', 40));
    expect(peaksFor('NOT valid!', 'abcdef', 40)).toEqual(peaksFor(null, 'abcdef', 40));
  });
  it('round-trips through the database and sidecar JSON; old JSON without peaks still loads', () => {
    const db = nodeDriver();
    migrate(db);
    const repo = new Repo(db);
    const r = rec('2026-12-15', { peaks: '05az' } as never);
    repo.addAsMain(r);
    const got = repo.get(r.id)!;
    expect(got.peaks).toBe('05az');
    expect(fromJSON(toJSON(got)).peaks).toBe('05az');
    const old = toJSON(got) as unknown as Record<string, unknown>;
    delete old.peaks;
    expect(fromJSON(old).peaks).toBeNull();
  });
});
