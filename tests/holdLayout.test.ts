import { describe, expect, it } from 'vitest';
import { holdCenterY } from '../src/ui/holdLayout';

const base = { tabBar: 84, holdSize: 124 };
describe('record button position', () => {
  it('stays at 56% when the clips fit above it (iPhone 15)', () => {
    const cy = holdCenterY({ ...base, H: 844, top: 47, listTop: 180, listH: 194 });
    expect(cy).toBe(Math.round(47 + 797 * 0.56));
  });
  it('slides lower on a short screen so clips are not covered (iPhone SE)', () => {
    const plain = holdCenterY({ ...base, H: 667, top: 20, listTop: null, listH: null });
    const withClips = holdCenterY({ ...base, H: 667, top: 20, listTop: 180, listH: 194 });
    expect(withClips).toBeGreaterThan(plain);
  });
  it('never pushes the button into the caption or tab bar', () => {
    const cy = holdCenterY({ ...base, H: 667, top: 20, listTop: 180, listH: 600 });
    expect(cy + 62 + 36 + 64).toBeLessThanOrEqual(667 - 84);
  });
});
