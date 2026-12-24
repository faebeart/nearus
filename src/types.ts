export type Platform = 'ios' | 'android' | 'web';

export type MapStyle = 'auto' | 'light' | 'dark' | 'satellite';

export type RouteMode = 'air' | 'walk' | 'bike' | 'car';

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

export interface Session {
  mode: 'supabase' | 'demo';
  circleId: string;
  circleName: string;
  inviteCode?: string;
  memberId: string;
  deviceToken: string;
}

export interface CircleMember {
  id: string;
  circle_id: string;
  display_name: string;
  avatar_emoji: string;
  avatar_color: string;
  platform: Platform;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  heading: number | null;
  speed: number | null;
  battery_level: number | null;
  is_charging: boolean | null;
  status_note: string;
  is_sharing: boolean;
  last_updated_at: string | null;
  ping_requested_at: string | null;
  ping_requested_by: string | null;
  wave_emoji: string | null;
  wave_from: string | null;
  wave_at: string | null;
  has_push: boolean;
  is_self: boolean;
}

export interface SavedPlace {
  id: string;
  circle_id: string;
  owner_member_id: string | null;
  name: string;
  emoji: string;
  lat: number;
  lng: number;
  radius_m: number;
  created_at?: string;
}

export interface HomePlaceInput {
  lat: number;
  lng: number;
  label?: string;
}

export interface DraftPlace {
  name: string;
  emoji: string;
  lat: number;
  lng: number;
  radiusM: number;
  personal: boolean;
}

export interface RouteResult {
  mode: Exclude<RouteMode, 'air'>;
  coordinates: [number, number][];
  distanceMeters: number;
  durationSeconds: number;
}

export interface MovementInfo {
  kind: 'stationary' | 'walking' | 'cycling' | 'driving';
  kmh: number;
  emoji: string;
  label: string;
}

export interface LocationPayload {
  lat: number;
  lng: number;
  accuracy: number | null;
  heading: number | null;
  speed: number | null;
  batteryLevel: number | null;
  isCharging: boolean | null;
}

export interface JoinOrCreateResult {
  circle_id: string;
  circle_name: string;
  member_id: string;
  device_token: string;
}

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

export const QUICK_STATUS_OPTIONS = [
  'Unterwegs 🚶',
  'Gleich da ⚡',
  'Zuhause 🏠',
  'Kaffee? ☕',
] as const;

export const QUICK_REPLY_OPTIONS = [
  'Unterwegs 🚶',
  'Gleich da ⚡',
  'Zuhause 🏠',
] as const;

export const WAVE_EMOJIS = ['👋', '☕', '🚗', '📍'] as const;

export const PLACE_PRESETS = [
  { name: 'Zuhause', emoji: '🏠', personal: true },
  { name: 'Arbeit', emoji: '💼', personal: true },
  { name: 'Uni', emoji: '🎓', personal: true },
  { name: 'Gym', emoji: '🏋️', personal: false },
  { name: 'Lieblingscafé', emoji: '☕', personal: false },
] as const;

export const AVATAR_EMOJIS = [
  '😊',
  '😎',
  '🦊',
  '🐻',
  '🐱',
  '🐶',
  '🌟',
  '🚀',
  '🎧',
  '☕',
  '🌿',
  '⚡',
];

export const AVATAR_COLORS = [
  '#0A84FF',
  '#30D158',
  '#FF9F0A',
  '#FF375F',
  '#BF5AF2',
  '#64D2FF',
  '#FF6B35',
  '#5E5CE6',
];
