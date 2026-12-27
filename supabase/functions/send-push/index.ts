// Supabase Edge Function: send-push (Zero-Dependency Pure Web Crypto!)
// Implements RFC 8291 (aes128gcm) + RFC 8292 (VAPID ES256) natively with
// crypto.subtle and fetch — NO npm:web-push or Node polyfill issues in Deno.
//
// Required Edge Function Secrets:
//   VAPID_PUBLIC_KEY
//   VAPID_PRIVATE_KEY
//   VAPID_SUBJECT  (e.g. "mailto:you@example.com")
//
// Set "Verify JWT" to OFF in Supabase Edge Function settings.

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const QUICK_REPLY_ACTIONS = [
  { action: 'status:Unterwegs 🚶', title: '🚶 Unterwegs' },
  { action: 'status:Gleich da ⚡', title: '⚡ Gleich da' },
  { action: 'status:Zuhause 🏠', title: '🏠 Zuhause' },
];

const textEncoder = new TextEncoder();

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(input: string): Uint8Array {
  const cleaned = input.trim().replace(/^['"]|['"]$/g, '').replace(/\s+/g, '');
  const padding = '='.repeat((4 - (cleaned.length % 4)) % 4);
  const base64 = (cleaned + padding).replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const arr of arrays) {
    out.set(arr, offset);
    offset += arr.length;
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function hkdfDeriveBytes(
  ikm: Uint8Array,
  salt: Uint8Array,
  info: Uint8Array,
  byteLength: number
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', toArrayBuffer(ikm), 'HKDF', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: toArrayBuffer(salt), info: toArrayBuffer(info) },
    key,
    byteLength * 8
  );
  return new Uint8Array(bits);
}

async function buildVapidAuthHeader(
  endpoint: string,
  subject: string,
  vapidPublicKeyB64: string,
  vapidPrivateKeyB64: string
): Promise<string> {
  const cleanPublic = vapidPublicKeyB64.trim().replace(/^['"]|['"]$/g, '').replace(/\s+/g, '');
  const cleanPrivate = vapidPrivateKeyB64.trim().replace(/^['"]|['"]$/g, '').replace(/\s+/g, '');
  const normalizedSubject =
    subject.startsWith('mailto:') || subject.startsWith('https://')
      ? subject.trim()
      : `mailto:${subject.trim()}`;

  const pubBytes = base64UrlDecode(cleanPublic);
  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) {
    throw new Error(`Invalid VAPID_PUBLIC_KEY length (${pubBytes.length} bytes, expected 65)`);
  }

  const privBytes = base64UrlDecode(cleanPrivate);
  if (privBytes.length !== 32) {
    throw new Error(`Invalid VAPID_PRIVATE_KEY length (${privBytes.length} bytes, expected 32)`);
  }

  const x = base64UrlEncode(pubBytes.slice(1, 33));
  const y = base64UrlEncode(pubBytes.slice(33, 65));
  const d = base64UrlEncode(privBytes);

  const signingKey = await crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x, y, d, key_ops: ['sign'], ext: true },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );

  const aud = new URL(endpoint).origin;
  const nowSec = Math.floor(Date.now() / 1000);
  const headerB64 = base64UrlEncode(
    textEncoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))
  );
  const payloadB64 = base64UrlEncode(
    textEncoder.encode(
      JSON.stringify({ aud, exp: nowSec + 12 * 60 * 60, sub: normalizedSubject })
    )
  );

  const signingInput = `${headerB64}.${payloadB64}`;
  const sigBuf = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    signingKey,
    toArrayBuffer(textEncoder.encode(signingInput))
  );

  const jwt = `${signingInput}.${base64UrlEncode(new Uint8Array(sigBuf))}`;
  return `vapid t=${jwt}, k=${cleanPublic}`;
}

async function encryptWebPushPayload(
  plaintext: string,
  uaPublicKeyB64: string,
  authSecretB64: string
): Promise<Uint8Array> {
  const uaPublicBytes = base64UrlDecode(uaPublicKeyB64);
  if (uaPublicBytes.length !== 65 || uaPublicBytes[0] !== 0x04) {
    throw new Error(`Invalid subscription p256dh length (${uaPublicBytes.length})`);
  }

  const authSecret = base64UrlDecode(authSecretB64);
  if (authSecret.length !== 16) {
    throw new Error(`Invalid subscription auth length (${authSecret.length})`);
  }

  const uaPublicKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(uaPublicBytes),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const asKeyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );
  const asPublicBytes = new Uint8Array(
    await crypto.subtle.exportKey('raw', asKeyPair.publicKey)
  );

  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: uaPublicKey },
      asKeyPair.privateKey,
      256
    )
  );

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyInfo = concatBytes(
    textEncoder.encode('WebPush: info\0'),
    uaPublicBytes,
    asPublicBytes
  );
  const ikm = await hkdfDeriveBytes(ecdhSecret, authSecret, keyInfo, 32);
  const cek = await hkdfDeriveBytes(ikm, salt, textEncoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdfDeriveBytes(ikm, salt, textEncoder.encode('Content-Encoding: nonce\0'), 12);

  const aesKey = await crypto.subtle.importKey('raw', toArrayBuffer(cek), 'AES-GCM', false, [
    'encrypt',
  ]);
  const padded = concatBytes(textEncoder.encode(plaintext), new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(nonce), tagLength: 128 },
      aesKey,
      toArrayBuffer(padded)
    )
  );

  const header = new Uint8Array(86);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096, false);
  header[20] = asPublicBytes.length;
  header.set(asPublicBytes, 21);

  return concatBytes(header, ciphertext);
}

interface PushSubscriptionData {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

interface SendPushRequest {
  device_token: string;
  target_member_id: string;
  type: 'wave' | 'ping' | 'test';
  emoji?: string;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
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
    const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY')?.trim();
    const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY')?.trim();
    const vapidSubject = Deno.env.get('VAPID_SUBJECT')?.trim() || 'mailto:nearus@example.com';

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ ok: false, sent: false, error: 'Missing SUPABASE_URL or service role key' }, 503);
    }
    if (!vapidPublicKey || !vapidPrivateKey) {
      return jsonResponse(
        { ok: false, sent: false, error: 'VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY Secrets fehlen in Supabase' },
        503
      );
    }

    const body = (await req.json()) as SendPushRequest;
    if (!body?.device_token || !body?.target_member_id) {
      return jsonResponse({ ok: false, sent: false, error: 'Missing required fields' }, 400);
    }

    const dbHeaders: Record<string, string> = {
      apikey: serviceRoleKey,
      'Content-Type': 'application/json',
    };
    if (serviceRoleKey.startsWith('eyJ')) {
      dbHeaders.Authorization = `Bearer ${serviceRoleKey}`;
    }

    const callerRes = await fetch(
      `${supabaseUrl}/rest/v1/members?select=id,circle_id,display_name&device_token=eq.${encodeURIComponent(
        body.device_token
      )}&limit=1`,
      { headers: dbHeaders }
    );
    if (!callerRes.ok) {
      const errText = await callerRes.text().catch(() => '');
      return jsonResponse(
        { ok: false, sent: false, error: `DB caller lookup failed (${callerRes.status}): ${errText.slice(0, 160)}` },
        502
      );
    }
    const callers = (await callerRes.json()) as Array<{
      id: string;
      circle_id: string;
      display_name: string;
    }>;
    const caller = callers?.[0];
    if (!caller) {
      return jsonResponse({ ok: false, sent: false, error: 'Invalid device session (bitte Circle neu beitreten)' }, 403);
    }

    const targetRes = await fetch(
      `${supabaseUrl}/rest/v1/members?select=id,display_name,push_subscription&id=eq.${encodeURIComponent(
        body.target_member_id
      )}&circle_id=eq.${encodeURIComponent(caller.circle_id)}&limit=1`,
      { headers: dbHeaders }
    );
    if (!targetRes.ok) {
      const errText = await targetRes.text().catch(() => '');
      return jsonResponse(
        { ok: false, sent: false, error: `DB target lookup failed (${targetRes.status}): ${errText.slice(0, 160)}` },
        502
      );
    }
    const targets = (await targetRes.json()) as Array<{
      id: string;
      display_name: string;
      push_subscription: PushSubscriptionData | null;
    }>;
    const target = targets?.[0];
    if (!target) {
      return jsonResponse({ ok: false, sent: false, error: 'Empfänger nicht im Circle gefunden' }, 404);
    }

    const sub = target.push_subscription;
    if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) {
      return jsonResponse({
        ok: true,
        sent: false,
        reason: 'no_subscription',
        error: `${target.display_name} hat Push-Benachrichtigungen noch nicht aktiviert.`,
      });
    }

    const emoji = (body.emoji ?? '👋').slice(0, 8);
    const isTest = body.type === 'test';
    const isWave = body.type === 'wave';

    const payloadJson = JSON.stringify({
      title: isTest
        ? '✅ NearUs Server-Push funktioniert!'
        : isWave
          ? `${emoji} ${caller.display_name}`
          : `📍 ${caller.display_name}`,
      body: isTest
        ? 'Echter Hintergrund-Push kommt an — teste die Buttons direkt hier!'
        : isWave
          ? 'hat dich angestupst — antworte direkt mit deinem Status'
          : 'fragt nach deinem Standort — kurz antippen zum Aktualisieren',
      tag: isTest ? 'nearus-server-test' : isWave ? `wave-${caller.id}` : `ping-${caller.id}`,
      type: body.type,
      emoji,
      from: caller.display_name,
      actions: isWave || isTest ? QUICK_REPLY_ACTIONS : [],
    });

    const authHeader = await buildVapidAuthHeader(
      sub.endpoint,
      vapidSubject,
      vapidPublicKey,
      vapidPrivateKey
    );
    const encryptedBody = await encryptWebPushPayload(
      payloadJson,
      sub.keys.p256dh,
      sub.keys.auth
    );

    const pushRes = await fetch(sub.endpoint, {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: '3600',
        Urgency: 'high',
      },
      body: toArrayBuffer(encryptedBody),
    });

    if (!pushRes.ok) {
      const errText = await pushRes.text().catch(() => '');
      if (pushRes.status === 404 || pushRes.status === 410) {
        await fetch(
          `${supabaseUrl}/rest/v1/members?id=eq.${encodeURIComponent(target.id)}`,
          {
            method: 'PATCH',
            headers: dbHeaders,
            body: JSON.stringify({ push_subscription: null }),
          }
        );
      }
      return jsonResponse({
        ok: false,
        sent: false,
        statusCode: pushRes.status,
        error: `Push-Server (${pushRes.status}): ${errText.slice(0, 180) || pushRes.statusText}`,
      });
    }

    return jsonResponse({ ok: true, sent: true, statusCode: pushRes.status });
  } catch (err) {
    return jsonResponse(
      {
        ok: false,
        sent: false,
        error: err instanceof Error ? err.message : 'Unknown Edge Function error',
      },
      500
    );
  }
});
