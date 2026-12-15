/**
 * A recording's loudness outline, used to draw its waveform without decoding audio.
 * Stored as a short string: one base-36 digit (0–z) per bucket, quiet → loud.
 */
export const PEAK_BUCKETS = 64;

/** Reduce a stream of 0..1 levels (sampled while recording) to a fixed number of buckets. */
export function encodePeaks(levels: number[], buckets = PEAK_BUCKETS): string | null {
  if (levels.length < 2) return null;
  const n = Math.min(buckets, levels.length);
  let out = '';
  for (let b = 0; b < n; b++) {
    const from = Math.floor((b * levels.length) / n);
    const to = Math.max(from + 1, Math.floor(((b + 1) * levels.length) / n));
    let max = 0;
    for (let i = from; i < to; i++) max = Math.max(max, levels[i] || 0);
    out += Math.round(Math.max(0, Math.min(1, max)) * 35).toString(36);
  }
  return out;
}

export function isPeaks(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= 256 && /^[0-9a-z]+$/.test(v);
}

/** Decode to `count` values in 0..1. Without stored peaks, draws a calm stand-in from the id. */
export function peaksFor(peaks: string | null | undefined, id: string, count: number): number[] {
  if (isPeaks(peaks)) {
    const src = [...peaks].map((ch) => parseInt(ch, 36) / 35);
    return Array.from({ length: count }, (_, i) => {
      const x = (i / Math.max(1, count - 1)) * (src.length - 1);
      const a = src[Math.floor(x)];
      const b = src[Math.min(src.length - 1, Math.ceil(x))];
      return Math.max(0.08, a + (b - a) * (x - Math.floor(x)));
    });
  }
  let s = 0;
  for (const ch of id) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  return Array.from({ length: count }, (_, i) => {
    s = (s * 1103515245 + 12345) >>> 0;
    const r = (s >>> 8) / 0xffffff;
    const env = Math.pow(Math.sin((Math.PI * (i + 0.5)) / count), 0.5);
    return Math.max(0.1, (0.3 + 0.7 * r) * env);
  });
}
