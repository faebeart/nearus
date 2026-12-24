import type { CircleMember, LocationPayload, Platform, Session } from '../types';
import { generateInviteCode } from './invite';

const DEMO_MEMBERS_KEY = 'nearus.demo.members.v1';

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

export function createDemoSession(params: {
  circleName?: string;
  displayName?: string;
  avatarEmoji?: string;
  avatarColor?: string;
  platform?: Platform;
}): { session: Session; members: CircleMember[] } {
  const circleId = 'demo-circle';
  const myId = 'demo-self';
  const now = new Date().toISOString();
  const userPlatform = params.platform ?? 'android';
  const friendPlatform: Platform = userPlatform === 'ios' ? 'android' : 'ios';

  const self: CircleMember = {
    id: myId,
    circle_id: circleId,
    display_name: params.displayName?.trim() || 'You',
    avatar_emoji: params.avatarEmoji || '😎',
    avatar_color: params.avatarColor || '#0A84FF',
    platform: userPlatform,
    lat: DEFAULT_LAT,
    lng: DEFAULT_LNG,
    accuracy: 12,
    heading: null,
    speed: null,
    battery_level: 86,
    is_charging: false,
    status_note: '',
    is_sharing: true,
    last_updated_at: now,
    ping_requested_at: null,
    ping_requested_by: null,
    is_self: true,
  };

  const friend: CircleMember = {
    id: 'demo-friend',
    circle_id: circleId,
    display_name: 'Alex',
    avatar_emoji: '🦊',
    avatar_color: '#FF375F',
    platform: friendPlatform,
    lat: DEFAULT_LAT + 0.0085,
    lng: DEFAULT_LNG + 0.0115,
    accuracy: 18,
    heading: 42,
    speed: 1.2,
    battery_level: 64,
    is_charging: false,
    status_note: 'Grabbing coffee ☕',
    is_sharing: true,
    last_updated_at: now,
    ping_requested_at: null,
    ping_requested_by: null,
    is_self: false,
  };

  const members = [self, friend];
  saveDemoMembers(members);

  const session: Session = {
    mode: 'demo',
    circleId,
    circleName: params.circleName?.trim() || 'Demo Circle',
    inviteCode: generateInviteCode(),
    memberId: myId,
    deviceToken: 'demo-device-token',
  };

  return { session, members };
}

export function getDemoMembers(): CircleMember[] {
  const existing = loadDemoMembers();
  if (existing && existing.length > 0) return existing;
  return createDemoSession({}).members;
}

export function stepDemoFriend(members: CircleMember[], anchorLat?: number, anchorLng?: number): CircleMember[] {
  const t = Date.now() / 18000;
  const baseLat = anchorLat ?? DEFAULT_LAT;
  const baseLng = anchorLng ?? DEFAULT_LNG;

  const updated = members.map((m) => {
    if (m.is_self) return m;
    const offsetLat = 0.0072 + Math.sin(t) * 0.0018;
    const offsetLng = 0.0096 + Math.cos(t * 0.9) * 0.0022;
    return {
      ...m,
      lat: baseLat + offsetLat,
      lng: baseLng + offsetLng,
      last_updated_at: new Date().toISOString(),
    };
  });
  saveDemoMembers(updated);
  return updated;
}

export function updateDemoSelfLocation(payload: LocationPayload): CircleMember[] {
  const members = getDemoMembers();
  const prevSelf = members.find((m) => m.is_self);
  const firstFix = prevSelf && (prevSelf.lat === DEFAULT_LAT && prevSelf.lng === DEFAULT_LNG);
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
  } catch {
    // Ignore
  }
}
