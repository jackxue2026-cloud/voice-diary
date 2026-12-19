/**
 * Where the record button's centre sits on Today. Normally 56% down the usable height; on short
 * screens it slides lower so today's clips stay visible above it, but never into the caption or
 * the tab bar. Inputs must not change while a finger is on the button.
 */
export function holdCenterY(o: { H: number; top: number; tabBar: number; holdSize: number; listTop: number | null; listH: number | null }) {
  const base = o.top + (o.H - o.top) * 0.56;
  const max = Math.max(base, o.H - o.tabBar - (o.holdSize / 2 + 36 + 64));
  const wanted = o.listTop == null || o.listH == null ? 0 : o.listTop + o.listH + 20 + o.holdSize / 2;
  return Math.round(Math.min(Math.max(base, wanted), max));
}
