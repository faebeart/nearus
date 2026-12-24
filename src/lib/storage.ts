import type { MapStyle, Session, SupabaseConfig } from '../types';

const LEGACY_SESSION_KEY = 'nearus.session.v1';
const SESSIONS_KEY = 'nearus.sessions.v1';
const ACTIVE_CIRCLE_KEY = 'nearus.activeCircleId.v1';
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

export function loadSessions(): Session[] {
  const list = readJson<Session[]>(SESSIONS_KEY);
  if (Array.isArray(list) && list.length > 0) {
    return list;
  }

  // Seamless migration from single-circle storage
  const legacy = readJson<Session>(LEGACY_SESSION_KEY);
  if (legacy?.circleId && legacy?.deviceToken) {
    saveSessions([legacy]);
    saveActiveCircleId(legacy.circleId);
    return [legacy];
  }

  return [];
}

export function saveSessions(sessions: Session[]): void {
  writeJson(SESSIONS_KEY, sessions);
}

export function loadActiveCircleId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_CIRCLE_KEY);
  } catch {
    return null;
  }
}

export function saveActiveCircleId(circleId: string | null): void {
  try {
    if (!circleId) {
      localStorage.removeItem(ACTIVE_CIRCLE_KEY);
    } else {
      localStorage.setItem(ACTIVE_CIRCLE_KEY, circleId);
    }
  } catch {
    // Ignore
  }
}

export function upsertStoredSession(session: Session): Session[] {
  const existing = loadSessions().filter((s) => s.circleId !== session.circleId);
  const next = [...existing, session];
  saveSessions(next);
  saveActiveCircleId(session.circleId);
  return next;
}

export function removeStoredSession(circleId: string): {
  sessions: Session[];
  nextActive: Session | null;
} {
  const next = loadSessions().filter((s) => s.circleId !== circleId);
  saveSessions(next);
  if (next.length === 0) {
    try {
      localStorage.removeItem(LEGACY_SESSION_KEY);
    } catch {
      // Ignore
    }
    saveActiveCircleId(null);
    return { sessions: [], nextActive: null };
  }
  const currentActive = loadActiveCircleId();
  const nextActive =
    next.find((s) => s.circleId === currentActive) ?? next[0];
  saveActiveCircleId(nextActive.circleId);
  return { sessions: next, nextActive };
}

export function loadSession(): Session | null {
  const sessions = loadSessions();
  if (sessions.length === 0) return null;
  const activeId = loadActiveCircleId();
  return sessions.find((s) => s.circleId === activeId) ?? sessions[0];
}

export function saveSession(session: Session): void {
  upsertStoredSession(session);
}

export function clearSession(): void {
  try {
    localStorage.removeItem(LEGACY_SESSION_KEY);
    localStorage.removeItem(SESSIONS_KEY);
    localStorage.removeItem(ACTIVE_CIRCLE_KEY);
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
