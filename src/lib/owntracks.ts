export interface OwnTracksConfig {
  _type: 'configuration';
  mode: 3;
  url: string;
  auth: boolean;
  monitoring: 1;
  locatorInterval: number;
  locatorDisplacement: number;
  keepalive: number;
  positions: number;
  tid: string;
  deviceId: string;
  ignoreStaleLocations: number;
}

export function buildOwnTracksUrl(supabaseUrl: string, deviceTokens: string[]): string {
  const base = supabaseUrl.trim().replace(/\/+$/, '');
  const unique = Array.from(new Set(deviceTokens.map((t) => t.trim()).filter(Boolean)));
  return `${base}/functions/v1/owntracks-sync?tokens=${encodeURIComponent(unique.join(','))}`;
}

export function deriveTrackerId(displayName?: string): string {
  const letters = (displayName || 'NU')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();
  if (letters.length >= 2) return letters.slice(0, 2);
  if (letters.length === 1) return `${letters}X`;
  return 'NU';
}

export function buildOwnTracksConfig(params: {
  url: string;
  displayName?: string;
  intervalSec?: number;
}): OwnTracksConfig {
  const interval = params.intervalSec ?? 1800; // 30 minutes
  return {
    _type: 'configuration',
    mode: 3, // HTTP mode
    url: params.url,
    auth: false,
    monitoring: 1, // Significant Changes — ~1-2% battery/day on iOS & Android
    locatorInterval: interval,
    locatorDisplacement: 200,
    keepalive: interval,
    positions: 1,
    tid: deriveTrackerId(params.displayName),
    deviceId: 'nearus',
    ignoreStaleLocations: 0,
  };
}

function utf8ToBase64(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function buildOwnTracksDeepLink(config: OwnTracksConfig): string {
  const encoded = encodeURIComponent(utf8ToBase64(JSON.stringify(config)));
  return `owntracks:///config?inline=${encoded}`;
}

export function downloadOwnTracksFile(config: OwnTracksConfig): void {
  const blob = new Blob([JSON.stringify(config, null, 2)], {
    type: 'application/json',
  });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = 'nearus-owntracks.otrc';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export async function testOwnTracksEndpoint(
  url: string,
  lat: number,
  lng: number
): Promise<{ ok: boolean; updated: number; error?: string }> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        _type: 'location',
        lat,
        lon: lng,
        acc: 15,
        tst: Math.floor(Date.now() / 1000),
      }),
    });

    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
      if (res.status === 401) {
        return {
          ok: false,
          updated: 0,
          error: '401 Unauthorized — bitte bei „owntracks-sync“ Verify JWT ausschalten!',
        };
      }
      if (res.status === 404) {
        return {
          ok: false,
          updated: 0,
          error: '404 — Edge Function „owntracks-sync“ noch nicht in Supabase angelegt.',
        };
      }
      return {
        ok: false,
        updated: 0,
        error: data?.error || data?.message || `HTTP ${res.status}`,
      };
    }

    const updated = Number(res.headers.get('X-NearUs-Updated') ?? '0');
    return { ok: true, updated: Number.isFinite(updated) ? updated : 0 };
  } catch (err) {
    return {
      ok: false,
      updated: 0,
      error: err instanceof Error ? err.message : 'Netzwerkfehler',
    };
  }
}
