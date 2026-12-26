const textEncoder = new TextEncoder();

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlDecode(input: string): Uint8Array {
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
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(salt),
      info: toArrayBuffer(info),
    },
    key,
    byteLength * 8
  );
  return new Uint8Array(bits);
}

export async function buildVapidAuthHeader(
  endpoint: string,
  subject: string,
  vapidPublicKeyB64: string,
  vapidPrivateKeyB64: string,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<string> {
  const cleanPublic = vapidPublicKeyB64.trim().replace(/^['"]|['"]$/g, '').replace(/\s+/g, '');
  const cleanPrivate = vapidPrivateKeyB64.trim().replace(/^['"]|['"]$/g, '').replace(/\s+/g, '');
  const normalizedSubject =
    subject.startsWith('mailto:') || subject.startsWith('https://')
      ? subject.trim()
      : `mailto:${subject.trim()}`;

  const pubBytes = base64UrlDecode(cleanPublic);
  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) {
    throw new Error(`Invalid VAPID public key length (${pubBytes.length})`);
  }

  const privBytes = base64UrlDecode(cleanPrivate);
  if (privBytes.length !== 32) {
    throw new Error(`Invalid VAPID private key length (${privBytes.length})`);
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
  const headerB64 = base64UrlEncode(
    textEncoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))
  );
  const payloadB64 = base64UrlEncode(
    textEncoder.encode(
      JSON.stringify({
        aud,
        exp: nowSec + 12 * 60 * 60,
        sub: normalizedSubject,
      })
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

export async function encryptWebPushPayload(
  plaintext: string,
  uaPublicKeyB64: string,
  authSecretB64: string
): Promise<Uint8Array> {
  const uaPublicBytes = base64UrlDecode(uaPublicKeyB64);
  if (uaPublicBytes.length !== 65 || uaPublicBytes[0] !== 0x04) {
    throw new Error(`Invalid subscription p256dh key length (${uaPublicBytes.length})`);
  }

  const authSecret = base64UrlDecode(authSecretB64);
  if (authSecret.length !== 16) {
    throw new Error(`Invalid subscription auth secret length (${authSecret.length})`);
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

  // RFC 8291 Section 3.3: IKM = HKDF(salt=auth_secret, ikm=ecdh_secret, info="WebPush: info\0" || ua_public || as_public, L=32)
  const keyInfo = concatBytes(
    textEncoder.encode('WebPush: info\0'),
    uaPublicBytes,
    asPublicBytes
  );
  const ikm = await hkdfDeriveBytes(ecdhSecret, authSecret, keyInfo, 32);

  // RFC 8291 Section 3.4: CEK (16 bytes) & Nonce (12 bytes)
  const cekInfo = textEncoder.encode('Content-Encoding: aes128gcm\0');
  const nonceInfo = textEncoder.encode('Content-Encoding: nonce\0');
  const cek = await hkdfDeriveBytes(ikm, salt, cekInfo, 16);
  const nonce = await hkdfDeriveBytes(ikm, salt, nonceInfo, 12);

  const aesKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(cek),
    'AES-GCM',
    false,
    ['encrypt']
  );

  // Single final record delimiter 0x02 (RFC 8188)
  const padded = concatBytes(textEncoder.encode(plaintext), new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(nonce), tagLength: 128 },
      aesKey,
      toArrayBuffer(padded)
    )
  );

  // RFC 8188 header: salt (16) || rs (4, BE uint32 = 4096) || idlen (1 = 65) || keyid (65)
  const header = new Uint8Array(86);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096, false);
  header[20] = asPublicBytes.length;
  header.set(asPublicBytes, 21);

  return concatBytes(header, ciphertext);
}
