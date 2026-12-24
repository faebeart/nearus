import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import type {
  CircleMember,
  JoinOrCreateResult,
  LocationPayload,
  Platform,
  SupabaseConfig,
} from '../types';
import { normalizeInviteCode } from './invite';
import { loadRuntimeSupabaseConfig } from './storage';

let cachedClient: SupabaseClient | null = null;
let cachedKey = '';

export function resolveSupabaseConfig(): {
  config: SupabaseConfig | null;
  source: 'env' | 'local' | 'none';
} {
  const envUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  const envAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();

  if (envUrl && envAnonKey) {
    return {
      config: { url: envUrl.replace(/\/+$/, ''), anonKey: envAnonKey },
      source: 'env',
    };
  }

  const runtime = loadRuntimeSupabaseConfig();
  if (runtime) {
    return { config: runtime, source: 'local' };
  }

  return { config: null, source: 'none' };
}

export function getSupabaseClient(): SupabaseClient {
  const { config } = resolveSupabaseConfig();
  if (!config) {
    throw new Error('Supabase is not configured yet.');
  }
  const key = `${config.url}::${config.anonKey}`;
  if (!cachedClient || cachedKey !== key) {
    cachedClient = createClient(config.url, config.anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
      realtime: {
        params: {
          eventsPerSecond: 5,
        },
      },
    });
    cachedKey = key;
  }
  return cachedClient;
}

export function resetSupabaseClient(): void {
  cachedClient = null;
  cachedKey = '';
}

export async function rpcCreateCircle(params: {
  circleName: string;
  inviteCode: string;
  displayName: string;
  avatarEmoji: string;
  avatarColor: string;
  platform: Platform;
}): Promise<JoinOrCreateResult> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('create_circle', {
    p_circle_name: params.circleName.trim(),
    p_invite_code: normalizeInviteCode(params.inviteCode),
    p_display_name: params.displayName.trim(),
    p_avatar_emoji: params.avatarEmoji,
    p_avatar_color: params.avatarColor,
    p_platform: params.platform,
  });
  if (error) throw new Error(error.message);
  return data as JoinOrCreateResult;
}

export async function rpcJoinCircle(params: {
  inviteCode: string;
  displayName: string;
  avatarEmoji: string;
  avatarColor: string;
  platform: Platform;
}): Promise<JoinOrCreateResult> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('join_circle', {
    p_invite_code: normalizeInviteCode(params.inviteCode),
    p_display_name: params.displayName.trim(),
    p_avatar_emoji: params.avatarEmoji,
    p_avatar_color: params.avatarColor,
    p_platform: params.platform,
  });
  if (error) throw new Error(error.message);
  return data as JoinOrCreateResult;
}

export async function rpcGetCircleMembers(deviceToken: string): Promise<CircleMember[]> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('get_circle_members', {
    p_device_token: deviceToken,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as CircleMember[];
}

export async function rpcUpdateMyLocation(
  deviceToken: string,
  payload: LocationPayload
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc('update_my_location', {
    p_device_token: deviceToken,
    p_lat: payload.lat,
    p_lng: payload.lng,
    p_accuracy: payload.accuracy,
    p_heading: payload.heading,
    p_speed: payload.speed,
    p_battery_level: payload.batteryLevel,
    p_is_charging: payload.isCharging,
  });
  if (error) throw new Error(error.message);
}

export async function rpcUpdateMyProfile(
  deviceToken: string,
  updates: {
    displayName?: string;
    avatarEmoji?: string;
    avatarColor?: string;
    isSharing?: boolean;
    statusNote?: string;
  }
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc('update_my_profile', {
    p_device_token: deviceToken,
    p_display_name: updates.displayName ?? null,
    p_avatar_emoji: updates.avatarEmoji ?? null,
    p_avatar_color: updates.avatarColor ?? null,
    p_is_sharing: updates.isSharing ?? null,
    p_status_note: updates.statusNote ?? null,
  });
  if (error) throw new Error(error.message);
}

export async function rpcPingMember(
  deviceToken: string,
  targetMemberId: string
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc('ping_member', {
    p_device_token: deviceToken,
    p_target_member_id: targetMemberId,
  });
  if (error) throw new Error(error.message);
}

export async function rpcLeaveCircle(deviceToken: string): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc('leave_circle', {
    p_device_token: deviceToken,
  });
  if (error) throw new Error(error.message);
}

export interface CircleRealtimeHandle {
  notifyRefresh: () => void;
  unsubscribe: () => void;
}

export function subscribeToCircle(
  circleId: string,
  onRefresh: () => void
): CircleRealtimeHandle {
  const client = getSupabaseClient();
  const channel: RealtimeChannel = client.channel(`circle:${circleId}`, {
    config: { broadcast: { self: false } },
  });

  channel
    .on('broadcast', { event: 'refresh' }, () => {
      onRefresh();
    })
    .subscribe();

  return {
    notifyRefresh: () => {
      void channel.send({
        type: 'broadcast',
        event: 'refresh',
        payload: { ts: Date.now() },
      });
    },
    unsubscribe: () => {
      void client.removeChannel(channel);
    },
  };
}
