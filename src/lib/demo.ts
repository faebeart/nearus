import type {
  CircleMember,
  HomePlaceInput,
  LocationPayload,
  Platform,
  SavedPlace,
  Session,
} from '../types';
import { generateInviteCode } from './invite';

const DEMO_MEMBERS_KEY = 'nearus.demo.members.v1';
const DEMO_PLACES_KEY = 'nearus.demo.places.v1';

const DEFAULT_LAT = 52.52;
const DEFAULT_LNG = 13.405;

function loadDemoMembers(): CircleMember[] | null {
  try {
    const raw = localStorage.getItem(DEMO_MEMBERS_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as CircleMember[];
  } catch {
    return null;
  }
}

function saveDemoMembers(members: CircleMember[]): void {
  try {
    localStorage.setItem(DEMO_MEMBERS_KEY, JSON.stringify(members));
  } catch {
    // Ignore
  }
}

function loadDemoPlaces(): SavedPlace[] {
  try {
    const raw = localStorage.getItem(DEMO_PLACES_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as SavedPlace[];
  } catch {
    return [];
  }
}

function saveDemoPlaces(places: SavedPlace[]): void {
  try {
    localStorage.setItem(DEMO_PLACES_KEY, JSON.stringify(places));
  } catch {
    // Ignore
  }
}

export function createDemoSession(params: {
  circleName?: string;
  displayName?: string;
  avatarEmoji?: string;
  avatarColor?: string;
  platform?: Platform;
  homePlace?: HomePlaceInput | null;
}): { session: Session; members: CircleMember[]; places: SavedPlace[] } {
  const circleId = 'demo-circle';
  const myId = 'demo-self';
  const now = new Date().toISOString();
  const userPlatform = params.platform ?? 'android';
  const friendPlatform: Platform = userPlatform === 'ios' ? 'android' : 'ios';
  const selfLat = params.homePlace?.lat ?? DEFAULT_LAT;
  const selfLng = params.homePlace?.lng ?? DEFAULT_LNG;

  const self: CircleMember = {
    id: myId,
    circle_id: circleId,
    display_name: params.displayName?.trim() || 'You',
    avatar_emoji: params.avatarEmoji || '😎',
    avatar_color: params.avatarColor || '#0A84FF',
    platform: userPlatform,
    lat: selfLat,
    lng: selfLng,
    accuracy: 12,
    heading: null,
    speed: 0,
    battery_level: 86,
    is_charging: false,
    status_note: '',
    is_sharing: true,
    last_updated_at: now,
    ping_requested_at: null,
    ping_requested_by: null,
    wave_emoji: null,
    wave_from: null,
    wave_at: null,
    has_push: false,
    is_self: true,
  };

  const friend: CircleMember = {
    id: 'demo-friend',
    circle_id: circleId,
    display_name: 'Alex',
    avatar_emoji: '🦊',
    avatar_color: '#FF375F',
    platform: friendPlatform,
    lat: selfLat + 0.0085,
    lng: selfLng + 0.0115,
    accuracy: 18,
    heading: 42,
    speed: 1.5,
    battery_level: 64,
    is_charging: false,
    status_note: 'Kaffee holen ☕',
    is_sharing: true,
    last_updated_at: now,
    ping_requested_at: null,
    ping_requested_by: null,
    wave_emoji: null,
    wave_from: null,
    wave_at: null,
    has_push: false,
    is_self: false,
  };

  const members = [self, friend];
  saveDemoMembers(members);

  const places: SavedPlace[] = params.homePlace
    ? [
        {
          id: 'demo-home',
          circle_id: circleId,
          owner_member_id: myId,
          name: 'Zuhause',
          emoji: '🏠',
          lat: params.homePlace.lat,
          lng: params.homePlace.lng,
          radius_m: 120,
          created_at: now,
        },
      ]
    : [
        {
          id: 'demo-home',
          circle_id: circleId,
          owner_member_id: myId,
          name: 'Zuhause',
          emoji: '🏠',
          lat: selfLat,
          lng: selfLng,
          radius_m: 120,
          created_at: now,
        },
      ];
  saveDemoPlaces(places);

  const session: Session = {
    mode: 'demo',
    circleId,
    circleName: params.circleName?.trim() || 'Demo Circle',
    inviteCode: generateInviteCode(),
    memberId: myId,
    deviceToken: 'demo-device-token',
  };

  return { session, members, places };
}

export function getDemoMembers(): CircleMember[] {
  const existing = loadDemoMembers();
  if (existing && existing.length > 0) return existing;
  return createDemoSession({}).members;
}

export function getDemoPlaces(): SavedPlace[] {
  return loadDemoPlaces();
}

export function upsertDemoPlace(params: {
  id?: string;
  name: string;
  emoji: string;
  lat: number;
  lng: number;
  radiusM?: number;
  personal?: boolean;
}): SavedPlace[] {
  const places = loadDemoPlaces();
  const entry: SavedPlace = {
    id: params.id ?? `demo-place-${Date.now()}`,
    circle_id: 'demo-circle',
    owner_member_id: params.personal ? 'demo-self' : null,
    name: params.name.trim(),
    emoji: params.emoji,
    lat: params.lat,
    lng: params.lng,
    radius_m: params.radiusM ?? 120,
    created_at: new Date().toISOString(),
  };
  const next = params.id
    ? places.map((p) => (p.id === params.id ? entry : p))
    : [...places, entry];
  saveDemoPlaces(next);
  return next;
}

export function deleteDemoPlace(placeId: string): SavedPlace[] {
  const next = loadDemoPlaces().filter((p) => p.id !== placeId);
  saveDemoPlaces(next);
  return next;
}

export function stepDemoFriend(
  members: CircleMember[],
  anchorLat?: number,
  anchorLng?: number
): CircleMember[] {
  const t = Date.now() / 18000;
  const baseLat = anchorLat ?? DEFAULT_LAT;
  const baseLng = anchorLng ?? DEFAULT_LNG;

  const updated = members.map((m) => {
    if (m.is_self) return m;
    const offsetLat = 0.0072 + Math.sin(t) * 0.0018;
    const offsetLng = 0.0096 + Math.cos(t * 0.9) * 0.0022;
    const heading = Math.round(((Math.atan2(Math.cos(t * 0.9), Math.cos(t)) * 180) / Math.PI + 360) % 360);
    return {
      ...m,
      lat: baseLat + offsetLat,
      lng: baseLng + offsetLng,
      heading,
      speed: 1.6,
      last_updated_at: new Date().toISOString(),
    };
  });
  saveDemoMembers(updated);
  return updated;
}

export function updateDemoSelfLocation(payload: LocationPayload): CircleMember[] {
  const members = getDemoMembers();
  const prevSelf = members.find((m) => m.is_self);
  const firstFix = prevSelf && prevSelf.lat === DEFAULT_LAT && prevSelf.lng === DEFAULT_LNG;
  const next = members.map((m) =>
    m.is_self
      ? {
          ...m,
          lat: payload.lat,
          lng: payload.lng,
          accuracy: payload.accuracy,
          heading: payload.heading,
          speed: payload.speed,
          battery_level: payload.batteryLevel ?? m.battery_level,
          is_charging: payload.isCharging ?? m.is_charging,
          last_updated_at: new Date().toISOString(),
          ping_requested_at: null,
          ping_requested_by: null,
        }
      : firstFix
        ? {
            ...m,
            lat: payload.lat + 0.0072,
            lng: payload.lng + 0.0096,
            last_updated_at: new Date().toISOString(),
          }
        : m
  );
  saveDemoMembers(next);
  return next;
}

export function updateDemoSelfProfile(updates: {
  displayName?: string;
  avatarEmoji?: string;
  avatarColor?: string;
  isSharing?: boolean;
  statusNote?: string;
}): CircleMember[] {
  const members = getDemoMembers();
  const next = members.map((m) =>
    m.is_self
      ? {
          ...m,
          display_name: updates.displayName?.trim() || m.display_name,
          avatar_emoji: updates.avatarEmoji ?? m.avatar_emoji,
          avatar_color: updates.avatarColor ?? m.avatar_color,
          is_sharing: updates.isSharing ?? m.is_sharing,
          status_note: updates.statusNote ?? m.status_note,
        }
      : m
  );
  saveDemoMembers(next);
  return next;
}

export function clearDemoData(): void {
  try {
    localStorage.removeItem(DEMO_MEMBERS_KEY);
    localStorage.removeItem(DEMO_PLACES_KEY);
  } catch {
    // Ignore
  }
}
