export type Platform = 'ios' | 'android' | 'web';

export type MapStyle = 'auto' | 'light' | 'dark' | 'satellite';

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
  is_self: boolean;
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
