const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomChars(length: number): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return out;
}

export function generateInviteCode(): string {
  return `NEAR-${randomChars(4)}-${randomChars(4)}`;
}

export function normalizeInviteCode(input: string): string {
  return input
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

export function getInviteCodeFromUrl(search?: string): string | null {
  const raw = search ?? (typeof window !== 'undefined' ? window.location.search : '');
  if (!raw) return null;
  const params = new URLSearchParams(raw);
  const code = params.get('code');
  if (!code) return null;
  const normalized = normalizeInviteCode(code);
  return normalized.length >= 6 ? normalized : null;
}

export function buildInviteLink(inviteCode: string, baseUrl?: string): string {
  const rawBase =
    baseUrl ??
    (typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://example.com/');
  const url = new URL(rawBase);
  url.search = '';
  url.hash = '';
  url.searchParams.set('code', normalizeInviteCode(inviteCode));
  return url.toString();
}
