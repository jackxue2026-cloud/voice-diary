import * as Location from 'expo-location';
import type { Place } from '../core/model';

export type PlaceResult = { ok: true; place: Place } | { ok: false; reason: 'denied' | 'unavailable' };

function timeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

/** ~100 m precision is enough to remember "where I was" and avoids storing an exact address. */
const round = (v: number) => Math.round(v * 1000) / 1000;

export function placeName(a: Location.LocationGeocodedAddress | undefined): string | null {
  if (!a) return null;
  const parts: string[] = [];
  const push = (s?: string | null) => {
    if (s && !parts.includes(s)) parts.push(s);
  };
  push(a.district || a.subregion);
  push(a.city || a.region);
  if (!parts.length) push(a.region);
  push(a.country);
  // Keep it short: neighbourhood, city, country at most.
  return parts.slice(0, 3).join(', ') || null;
}

/**
 * Best-effort place capture. Never throws, never blocks saving.
 * Uses a recent cached fix when possible so it's fast and light on battery.
 */
export async function capturePlace(): Promise<PlaceResult> {
  try {
    let perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted && perm.canAskAgain) perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return { ok: false, reason: 'denied' };
    let pos = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60 * 1000, requiredAccuracy: 1000 }).catch(() => null);
    if (!pos) pos = await timeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), 12000).catch(() => null);
    if (!pos) return { ok: false, reason: 'unavailable' };
    const lat = round(pos.coords.latitude);
    const lon = round(pos.coords.longitude);
    // Reverse geocoding may need the network; offline we still keep the coordinates.
    const addr = await timeout(Location.reverseGeocodeAsync({ latitude: lat, longitude: lon }), 8000).catch(() => null);
    return { ok: true, place: { name: placeName(addr?.[0]), lat, lon } };
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
}

/** For entries saved offline with coordinates only: try naming them later. */
export async function nameFor(lat: number, lon: number): Promise<string | null> {
  const addr = await timeout(Location.reverseGeocodeAsync({ latitude: lat, longitude: lon }), 8000).catch(() => null);
  return placeName(addr?.[0] ?? undefined);
}
