import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import type {
  CircleMember,
  JoinOrCreateResult,
  LocationPayload,
  Platform,
  SavedPlace,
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

export async function rpcWaveMember(
  deviceToken: string,
  targetMemberId: string,
  emoji: string
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc('wave_member', {
    p_device_token: deviceToken,
    p_target_member_id: targetMemberId,
    p_emoji: emoji,
  });
  if (error) throw new Error(error.message);
}

export async function rpcClearMyWave(deviceToken: string): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc('clear_my_wave', {
    p_device_token: deviceToken,
  });
  if (error) throw new Error(error.message);
}

export async function rpcGetCirclePlaces(deviceToken: string): Promise<SavedPlace[]> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('get_circle_places', {
    p_device_token: deviceToken,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as SavedPlace[];
}

export async function rpcUpsertPlace(
  deviceToken: string,
  params: {
    id?: string;
    name: string;
    emoji: string;
    lat: number;
    lng: number;
    radiusM?: number;
    personal?: boolean;
  }
): Promise<SavedPlace> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('upsert_place', {
    p_device_token: deviceToken,
    p_name: params.name.trim(),
    p_emoji: params.emoji,
    p_lat: params.lat,
    p_lng: params.lng,
    p_radius_m: params.radiusM ?? 120,
    p_personal: Boolean(params.personal),
    p_place_id: params.id ?? null,
  });
  if (error) throw new Error(error.message);
  return data as SavedPlace;
}

export async function rpcDeletePlace(
  deviceToken: string,
  placeId: string
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc('delete_place', {
    p_device_token: deviceToken,
    p_place_id: placeId,
  });
  if (error) throw new Error(error.message);
}

export async function rpcSavePushSubscription(
  deviceToken: string,
  subscription: PushSubscriptionJSON | null
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc('save_push_subscription', {
    p_device_token: deviceToken,
    p_subscription: subscription,
  });
  if (error) throw new Error(error.message);
}

export async function invokeSendPush(
  deviceToken: string,
  targetMemberId: string,
  type: 'wave' | 'ping',
  emoji?: string
): Promise<boolean> {
  const { config } = resolveSupabaseConfig();
  if (!config) return false;
  try {
    const res = await fetch(`${config.url}/functions/v1/send-push`, {
      method: 'POST',
      headers: {
        apikey: config.anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        device_token: deviceToken,
        target_member_id: targetMemberId,
        type,
        emoji,
      }),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { sent?: boolean };
    return Boolean(data.sent);
  } catch {
    return false;
  }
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
