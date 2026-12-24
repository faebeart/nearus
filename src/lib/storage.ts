import type { MapStyle, Session, SupabaseConfig } from '../types';

const SESSION_KEY = 'nearus.session.v1';
const SUPABASE_CONFIG_KEY = 'nearus.supabase.v1';
const MAP_STYLE_KEY = 'nearus.mapStyle.v1';

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSession(): Session | null {
  return readJson<Session>(SESSION_KEY);
}

export function saveSession(session: Session): void {
  writeJson(SESSION_KEY, session);
}

export function clearSession(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore
  }
}

export function loadRuntimeSupabaseConfig(): SupabaseConfig | null {
  const parsed = readJson<SupabaseConfig>(SUPABASE_CONFIG_KEY);
  if (!parsed?.url || !parsed?.anonKey) return null;
  return {
    url: parsed.url.trim().replace(/\/+$/, ''),
    anonKey: parsed.anonKey.trim(),
  };
}

export function saveRuntimeSupabaseConfig(config: SupabaseConfig): void {
  writeJson(SUPABASE_CONFIG_KEY, {
    url: config.url.trim().replace(/\/+$/, ''),
    anonKey: config.anonKey.trim(),
  });
}

export function clearRuntimeSupabaseConfig(): void {
  try {
    localStorage.removeItem(SUPABASE_CONFIG_KEY);
  } catch {
    // Ignore
  }
}

export function loadMapStyle(): MapStyle {
  try {
    const val = localStorage.getItem(MAP_STYLE_KEY);
    if (val === 'auto' || val === 'light' || val === 'dark' || val === 'satellite') {
      return val;
    }
    if (val === 'osm') {
      return 'light';
    }
  } catch {
    // Ignore
  }
  return 'auto';
}

export function saveMapStyle(style: MapStyle): void {
  try {
    localStorage.setItem(MAP_STYLE_KEY, style);
  } catch {
    // Ignore
  }
}
