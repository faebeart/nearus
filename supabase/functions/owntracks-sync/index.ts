// Supabase Edge Function: owntracks-sync (Zero-Dependency!)
// Receives low-battery HTTP background location updates from the free
// open-source OwnTracks app on BOTH iPhone (App Store) & Android (Play Store)
// and writes them into all joined NearUs circles for that device.
//
// URL format:
//   https://<PROJECT_REF>.supabase.co/functions/v1/owntracks-sync?tokens=<tok1>,<tok2>
//
// Set "Verify JWT" to OFF in Supabase Edge Function settings.

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Expose-Headers': 'X-NearUs-Updated',
};

interface OwnTracksPayload {
  _type?: string;
  lat?: number;
  lon?: number;
  acc?: number;
  cog?: number;
  vel?: number; // km/h in OwnTracks
  batt?: number;
  bs?: number; // 0=unknown, 1=unplugged, 2=charging, 3=full
  tst?: number;
}

function jsonResponse(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', ...extraHeaders },
  });
}

function extractTokens(req: Request, url: URL): string[] {
  const fromQuery =
    url.searchParams.get('tokens') || url.searchParams.get('token') || '';
  const list = fromQuery
    .split(',')
    .map((t) => t.trim())
    .filter((t) => t.length >= 16);
  if (list.length > 0) return Array.from(new Set(list));

  // Optional fallback: HTTP Basic Auth password holds device token
  const auth = req.headers.get('Authorization') || '';
  if (auth.startsWith('Basic ')) {
    try {
      const decoded = atob(auth.slice(6));
      const idx = decoded.indexOf(':');
      const pass = idx >= 0 ? decoded.slice(idx + 1).trim() : '';
      if (pass.length >= 16) return [pass];
    } catch {
      // Ignore malformed Basic header
    }
  }

  return [];
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')?.replace(/\/+$/, '');
    const serviceRoleKey =
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim() ||
      Deno.env.get('SUPABASE_SECRET_KEY')?.trim();

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: 'Missing Supabase server credentials' }, 503);
    }

    const url = new URL(req.url);
    const tokens = extractTokens(req, url);
    if (tokens.length === 0) {
      return jsonResponse({ error: 'Missing device token in URL (?tokens=...)' }, 400);
    }

    const payload = (await req.json().catch(() => null)) as OwnTracksPayload | null;
    if (!payload) {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }

    // OwnTracks sends non-location messages like "lwt", "transition", "waypoints" — accept cleanly
    if (payload._type && payload._type !== 'location') {
      return jsonResponse([], 200, { 'X-NearUs-Updated': '0' });
    }

    const lat = Number(payload.lat);
    const lng = Number(payload.lon);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return jsonResponse({ error: 'Invalid lat/lon coordinates' }, 400);
    }

    const patch: Record<string, unknown> = {
      lat,
      lng,
      last_updated_at: new Date().toISOString(),
      ping_requested_at: null,
      ping_requested_by: null,
    };

    if (typeof payload.acc === 'number' && Number.isFinite(payload.acc) && payload.acc >= 0) {
      patch.accuracy = Math.round(payload.acc);
    }
    if (typeof payload.cog === 'number' && Number.isFinite(payload.cog) && payload.cog >= 0) {
      patch.heading = payload.cog;
    }
    if (typeof payload.vel === 'number' && Number.isFinite(payload.vel) && payload.vel >= 0) {
      // OwnTracks reports velocity in km/h; NearUs stores m/s
      patch.speed = payload.vel / 3.6;
    }
    if (typeof payload.batt === 'number' && Number.isFinite(payload.batt)) {
      patch.battery_level = Math.max(0, Math.min(100, Math.round(payload.batt)));
    }
    if (payload.bs === 2 || payload.bs === 3) {
      patch.is_charging = true;
    } else if (payload.bs === 1) {
      patch.is_charging = false;
    }

    const dbHeaders: Record<string, string> = {
      apikey: serviceRoleKey,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    };
    if (serviceRoleKey.startsWith('eyJ')) {
      dbHeaders.Authorization = `Bearer ${serviceRoleKey}`;
    }

    let updated = 0;
    for (const token of tokens) {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/members?device_token=eq.${encodeURIComponent(token)}`,
        {
          method: 'PATCH',
          headers: dbHeaders,
          body: JSON.stringify(patch),
        }
      );
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return jsonResponse(
          { error: `DB update failed (${res.status}): ${errText.slice(0, 160)}` },
          502
        );
      }
      const rows = (await res.json().catch(() => [])) as unknown[];
      updated += Array.isArray(rows) ? rows.length : 0;
    }

    // OwnTracks expects HTTP 200 with a JSON array (empty [] = no remote commands)
    return jsonResponse([], 200, { 'X-NearUs-Updated': String(updated) });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Unknown error' },
      500
    );
  }
});
