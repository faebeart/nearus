import type {
  CircleMember,
  MovementInfo,
  Platform,
  RouteMode,
  RouteResult,
  SavedPlace,
} from '../types';

const EARTH_RADIUS_M = 6371000;

export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '';
  if (meters < 25) return 'Right here';
  if (meters < 1000) return `${Math.round(meters / 10) * 10} m`;
  if (meters < 10000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.round(meters / 1000)} km`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem === 0 ? `${hrs} h` : `${hrs} h ${rem} min`;
}

export function formatRelativeTime(iso: string | null, nowMs = Date.now()): string {
  if (!iso) return 'Waiting for GPS…';
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return 'Unknown';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 20) return 'Live now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export function isFreshLive(iso: string | null, nowMs = Date.now()): boolean {
  if (!iso) return false;
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return false;
  return nowMs - ts < 120_000;
}

export function describeMovement(
  speedMps: number | null,
  lastUpdatedAt: string | null,
  nowMs = Date.now()
): MovementInfo | null {
  if (speedMps === null || !Number.isFinite(speedMps) || speedMps < 0) return null;
  if (!lastUpdatedAt) return null;
  const ts = new Date(lastUpdatedAt).getTime();
  if (!Number.isFinite(ts) || nowMs - ts > 3 * 60 * 1000) return null;

  const kmh = Math.round(speedMps * 3.6);
  if (speedMps < 0.7) {
    return { kind: 'stationary', kmh: 0, emoji: '🧍', label: 'Steht' };
  }
  if (kmh <= 8) {
    return { kind: 'walking', kmh, emoji: '🚶', label: `${kmh} km/h` };
  }
  if (kmh <= 25) {
    return { kind: 'cycling', kmh, emoji: '🚲', label: `${kmh} km/h` };
  }
  return { kind: 'driving', kmh, emoji: '🚗', label: `${kmh} km/h` };
}

export function findMatchingPlace(
  lat: number | null,
  lng: number | null,
  memberId: string,
  places: SavedPlace[],
  members: CircleMember[]
): { place: SavedPlace; label: string } | null {
  if (lat === null || lng === null || places.length === 0) return null;

  let best: { place: SavedPlace; dist: number } | null = null;
  for (const place of places) {
    const dist = haversineMeters(lat, lng, place.lat, place.lng);
    if (dist <= place.radius_m) {
      if (!best || dist < best.dist) {
        best = { place, dist };
      }
    }
  }

  if (!best) return null;

  const { place } = best;
  if (place.owner_member_id && place.owner_member_id !== memberId) {
    const owner = members.find((m) => m.id === place.owner_member_id);
    if (owner) {
      return {
        place,
        label: `${place.emoji} ${owner.display_name}s ${place.name}`,
      };
    }
  }

  return {
    place,
    label: `${place.emoji} ${place.name}`,
  };
}

export function detectPlatform(userAgent?: string): Platform {
  const ua =
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'web';
}

export function platformLabel(platform: Platform): string {
  if (platform === 'ios') return 'iPhone';
  if (platform === 'android') return 'Android';
  return 'Web';
}

export function buildDirectionsUrl(
  lat: number,
  lng: number,
  label?: string,
  platform?: Platform
): string {
  const resolved = platform ?? detectPlatform();
  const safeCoords = `${lat.toFixed(6)},${lng.toFixed(6)}`;
  if (resolved === 'ios') {
    const q = label ? `&q=${encodeURIComponent(label)}` : '';
    return `maps://?daddr=${safeCoords}${q}`;
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${safeCoords}`;
}

interface CacheEntry {
  label: string;
  ts: number;
}

const geocodeCache = new Map<string, CacheEntry>();
const GEOCODE_TTL_MS = 10 * 60 * 1000;
let lastGeocodeRequestMs = 0;

function coordKey(lat: number, lng: number): string {
  return `${lat.toFixed(3)},${lng.toFixed(3)}`;
}

export async function reverseGeocode(lat: number, lng: number): Promise<string | null> {
  const key = coordKey(lat, lng);
  const cached = geocodeCache.get(key);
  if (cached && Date.now() - cached.ts < GEOCODE_TTL_MS) {
    return cached.label;
  }

  // Respect Nominatim polite rate limiting (~1 req/sec)
  const now = Date.now();
  if (now - lastGeocodeRequestMs < 1100) {
    return cached?.label ?? null;
  }
  lastGeocodeRequestMs = now;

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat.toFixed(5)
    )}&lon=${encodeURIComponent(lng.toFixed(5))}&zoom=16&addressdetails=1`;
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      address?: Record<string, string>;
      name?: string;
      display_name?: string;
    };
    const addr = data.address ?? {};
    const primary =
      addr.road ||
      addr.pedestrian ||
      addr.neighbourhood ||
      addr.suburb ||
      data.name;
    const city =
      addr.city || addr.town || addr.village || addr.municipality || addr.county;
    const label =
      [primary, city].filter(Boolean).join(', ') ||
      data.display_name?.split(',').slice(0, 2).join(', ') ||
      null;
    if (label) {
      geocodeCache.set(key, { label, ts: Date.now() });
    }
    return label;
  } catch {
    return null;
  }
}

export async function forwardGeocode(
  query: string
): Promise<{ lat: number; lng: number; label: string } | null> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return null;
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(
      trimmed
    )}`;
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{
      lat: string;
      lon: string;
      display_name?: string;
    }>;
    if (!rows.length) return null;
    const first = rows[0];
    const lat = Number.parseFloat(first.lat);
    const lng = Number.parseFloat(first.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const label =
      first.display_name?.split(',').slice(0, 2).join(', ').trim() || trimmed;
    return { lat, lng, label };
  } catch {
    return null;
  }
}

export async function fetchRoute(
  mode: Exclude<RouteMode, 'air'>,
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): Promise<RouteResult | null> {
  const endpoint =
    mode === 'walk'
      ? { service: 'routed-foot', profile: 'walking' }
      : mode === 'bike'
        ? { service: 'routed-bike', profile: 'driving' }
        : { service: 'routed-car', profile: 'driving' };

  const url = `https://routing.openstreetmap.de/${endpoint.service}/route/v1/${endpoint.profile}/${fromLng.toFixed(
    6
  )},${fromLat.toFixed(6)};${toLng.toFixed(6)},${toLat.toFixed(
    6
  )}?overview=full&geometries=geojson`;

  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      code?: string;
      routes?: Array<{
        distance: number;
        duration: number;
        geometry?: { coordinates?: [number, number][] };
      }>;
    };
    const route = data.routes?.[0];
    const rawCoords = route?.geometry?.coordinates;
    if (!route || !rawCoords?.length) return null;

    const coordinates: [number, number][] = rawCoords.map(([lng, lat]) => [lat, lng]);
    return {
      mode,
      coordinates,
      distanceMeters: route.distance,
      durationSeconds: route.duration,
    };
  } catch {
    return null;
  }
}
