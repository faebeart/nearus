-- ============================================================================
-- NearUs — Private Location Sharing Schema for Supabase
-- ============================================================================
-- Run this entire file once in your Supabase project's SQL Editor.
-- It is idempotent and safe to re-run on an existing database (all existing
-- circles and members are preserved).
-- ============================================================================

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.circles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 60),
  invite_code_hash text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.circles(id) on delete cascade,
  device_token text not null unique,
  display_name text not null check (char_length(trim(display_name)) between 1 and 40),
  avatar_emoji text not null default '😊',
  avatar_color text not null default '#0A84FF',
  platform text not null default 'web' check (platform in ('ios', 'android', 'web')),
  lat double precision,
  lng double precision,
  accuracy double precision,
  heading double precision,
  speed double precision,
  battery_level integer check (battery_level is null or (battery_level >= 0 and battery_level <= 100)),
  is_charging boolean,
  status_note text not null default '' check (char_length(status_note) <= 120),
  is_sharing boolean not null default true,
  last_updated_at timestamptz,
  ping_requested_at timestamptz,
  ping_requested_by text,
  created_at timestamptz not null default now()
);

-- New columns for Wave ("Anstupsen") & Web Push (safe on existing DBs)
alter table public.members add column if not exists wave_emoji text;
alter table public.members add column if not exists wave_from text;
alter table public.members add column if not exists wave_at timestamptz;
alter table public.members add column if not exists push_subscription jsonb;

-- Saved favorite places ("Zuhause", "Arbeit", "Uni", "Gym", etc.)
create table if not exists public.places (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.circles(id) on delete cascade,
  owner_member_id uuid references public.members(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 40),
  emoji text not null default '🏠',
  lat double precision not null,
  lng double precision not null,
  radius_m integer not null default 120 check (radius_m between 40 and 1000),
  created_at timestamptz not null default now()
);

create index if not exists idx_members_circle_id on public.members(circle_id);
create index if not exists idx_members_device_token on public.members(device_token);
create index if not exists idx_places_circle_id on public.places(circle_id);

alter table public.circles enable row level security;
alter table public.members enable row level security;
alter table public.places enable row level security;

-- Lock down direct table access from public roles
revoke all on table public.circles from anon, authenticated;
revoke all on table public.members from anon, authenticated;
revoke all on table public.places from anon, authenticated;

-- Allow server-side Edge Functions (service_role) to read/update tables
grant select, insert, update, delete on table public.circles, public.members, public.places to service_role;

-- Helper: hash a normalized invite code with SHA-256
create or replace function public._hash_invite_code(p_code text)
returns text
language sql
immutable
set search_path = public, extensions
as $$
  select encode(extensions.digest(convert_to(upper(trim(coalesce(p_code, ''))), 'UTF8'), 'sha256'), 'hex');
$$;

-- Helper: generate a 32-byte random hex device token
create or replace function public._new_device_token()
returns text
language sql
volatile
set search_path = public, extensions
as $$
  select encode(extensions.gen_random_bytes(32), 'hex');
$$;

-- 1. Create a new circle and join as its first member
create or replace function public.create_circle(
  p_circle_name text,
  p_invite_code text,
  p_display_name text,
  p_avatar_emoji text default '😊',
  p_avatar_color text default '#0A84FF',
  p_platform text default 'web'
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_circle_name text := trim(coalesce(p_circle_name, ''));
  v_code text := upper(trim(coalesce(p_invite_code, '')));
  v_display_name text := trim(coalesce(p_display_name, ''));
  v_platform text := case when p_platform in ('ios', 'android', 'web') then p_platform else 'web' end;
  v_code_hash text;
  v_circle_id uuid;
  v_member_id uuid;
  v_token text;
begin
  if char_length(v_circle_name) < 1 or char_length(v_circle_name) > 60 then
    raise exception 'Circle name must be between 1 and 60 characters';
  end if;

  if char_length(v_code) < 6 then
    raise exception 'Invite code must be at least 6 characters';
  end if;

  if char_length(v_display_name) < 1 or char_length(v_display_name) > 40 then
    raise exception 'Display name must be between 1 and 40 characters';
  end if;

  v_code_hash := public._hash_invite_code(v_code);

  if exists (select 1 from public.circles where invite_code_hash = v_code_hash) then
    raise exception 'That invite code is already in use. Please generate a new one.';
  end if;

  insert into public.circles (name, invite_code_hash)
  values (v_circle_name, v_code_hash)
  returning id into v_circle_id;

  v_token := public._new_device_token();

  insert into public.members (
    circle_id, device_token, display_name, avatar_emoji, avatar_color, platform
  )
  values (
    v_circle_id,
    v_token,
    v_display_name,
    coalesce(nullif(trim(p_avatar_emoji), ''), '😊'),
    coalesce(nullif(trim(p_avatar_color), ''), '#0A84FF'),
    v_platform
  )
  returning id into v_member_id;

  return jsonb_build_object(
    'circle_id', v_circle_id,
    'circle_name', v_circle_name,
    'member_id', v_member_id,
    'device_token', v_token
  );
end;
$$;

-- 2. Join an existing circle using its secret invite code
create or replace function public.join_circle(
  p_invite_code text,
  p_display_name text,
  p_avatar_emoji text default '😊',
  p_avatar_color text default '#34C759',
  p_platform text default 'web'
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_code text := upper(trim(coalesce(p_invite_code, '')));
  v_display_name text := trim(coalesce(p_display_name, ''));
  v_platform text := case when p_platform in ('ios', 'android', 'web') then p_platform else 'web' end;
  v_code_hash text;
  v_circle public.circles%rowtype;
  v_member_id uuid;
  v_token text;
begin
  if char_length(v_code) < 6 then
    raise exception 'Please enter a valid invite code';
  end if;

  if char_length(v_display_name) < 1 or char_length(v_display_name) > 40 then
    raise exception 'Display name must be between 1 and 40 characters';
  end if;

  v_code_hash := public._hash_invite_code(v_code);

  select * into v_circle
  from public.circles
  where invite_code_hash = v_code_hash;

  if not found then
    raise exception 'Circle not found. Double-check the secret code and try again.';
  end if;

  v_token := public._new_device_token();

  insert into public.members (
    circle_id, device_token, display_name, avatar_emoji, avatar_color, platform
  )
  values (
    v_circle.id,
    v_token,
    v_display_name,
    coalesce(nullif(trim(p_avatar_emoji), ''), '😊'),
    coalesce(nullif(trim(p_avatar_color), ''), '#34C759'),
    v_platform
  )
  returning id into v_member_id;

  return jsonb_build_object(
    'circle_id', v_circle.id,
    'circle_name', v_circle.name,
    'member_id', v_member_id,
    'device_token', v_token
  );
end;
$$;

-- 3. Fetch all members in the caller's circle (never leaks device_tokens or
--    push subscriptions; masks coordinates server-side in Ghost Mode)
drop function if exists public.get_circle_members(text);
create or replace function public.get_circle_members(
  p_device_token text
)
returns table (
  id uuid,
  circle_id uuid,
  display_name text,
  avatar_emoji text,
  avatar_color text,
  platform text,
  lat double precision,
  lng double precision,
  accuracy double precision,
  heading double precision,
  speed double precision,
  battery_level integer,
  is_charging boolean,
  status_note text,
  is_sharing boolean,
  last_updated_at timestamptz,
  ping_requested_at timestamptz,
  ping_requested_by text,
  wave_emoji text,
  wave_from text,
  wave_at timestamptz,
  has_push boolean,
  is_self boolean
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_caller public.members%rowtype;
begin
  select * into v_caller
  from public.members m
  where m.device_token = p_device_token;

  if not found then
    raise exception 'Invalid or expired device session';
  end if;

  return query
  select
    m.id,
    m.circle_id,
    m.display_name,
    m.avatar_emoji,
    m.avatar_color,
    m.platform,
    case when m.id = v_caller.id or m.is_sharing then m.lat else null end,
    case when m.id = v_caller.id or m.is_sharing then m.lng else null end,
    case when m.id = v_caller.id or m.is_sharing then m.accuracy else null end,
    case when m.id = v_caller.id or m.is_sharing then m.heading else null end,
    case when m.id = v_caller.id or m.is_sharing then m.speed else null end,
    m.battery_level,
    m.is_charging,
    m.status_note,
    m.is_sharing,
    m.last_updated_at,
    case when m.id = v_caller.id then m.ping_requested_at else null end,
    case when m.id = v_caller.id then m.ping_requested_by else null end,
    case when m.id = v_caller.id then m.wave_emoji else null end,
    case when m.id = v_caller.id then m.wave_from else null end,
    case when m.id = v_caller.id then m.wave_at else null end,
    (m.push_subscription is not null) as has_push,
    (m.id = v_caller.id) as is_self
  from public.members m
  where m.circle_id = v_caller.circle_id
  order by (m.id = v_caller.id) desc, m.created_at asc;
end;
$$;

-- 4. Update caller's location (also callable directly by Apple Shortcuts!)
create or replace function public.update_my_location(
  p_device_token text,
  p_lat double precision,
  p_lng double precision,
  p_accuracy double precision default null,
  p_heading double precision default null,
  p_speed double precision default null,
  p_battery_level integer default null,
  p_is_charging boolean default null,
  p_status_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_member public.members%rowtype;
  v_clamped_battery integer := case
    when p_battery_level is null then null
    else greatest(0, least(100, p_battery_level))
  end;
begin
  if p_lat is null or p_lng is null or p_lat < -90 or p_lat > 90 or p_lng < -180 or p_lng > 180 then
    raise exception 'Invalid coordinates';
  end if;

  update public.members
  set
    lat = p_lat,
    lng = p_lng,
    accuracy = p_accuracy,
    heading = p_heading,
    speed = p_speed,
    battery_level = coalesce(v_clamped_battery, battery_level),
    is_charging = coalesce(p_is_charging, is_charging),
    status_note = coalesce(left(p_status_note, 120), status_note),
    last_updated_at = now(),
    ping_requested_at = null,
    ping_requested_by = null
  where device_token = p_device_token
  returning * into v_member;

  if not found then
    raise exception 'Invalid or expired device session';
  end if;

  return jsonb_build_object(
    'ok', true,
    'member_id', v_member.id,
    'circle_id', v_member.circle_id,
    'last_updated_at', v_member.last_updated_at
  );
end;
$$;

-- 5. Update caller's profile, quick status note, and Ghost Mode setting
create or replace function public.update_my_profile(
  p_device_token text,
  p_display_name text default null,
  p_avatar_emoji text default null,
  p_avatar_color text default null,
  p_is_sharing boolean default null,
  p_status_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_member public.members%rowtype;
begin
  update public.members
  set
    display_name = case
      when p_display_name is null then display_name
      when char_length(trim(p_display_name)) between 1 and 40 then trim(p_display_name)
      else display_name
    end,
    avatar_emoji = coalesce(nullif(trim(p_avatar_emoji), ''), avatar_emoji),
    avatar_color = coalesce(nullif(trim(p_avatar_color), ''), avatar_color),
    is_sharing = coalesce(p_is_sharing, is_sharing),
    status_note = coalesce(left(p_status_note, 120), status_note)
  where device_token = p_device_token
  returning * into v_member;

  if not found then
    raise exception 'Invalid or expired device session';
  end if;

  return jsonb_build_object(
    'ok', true,
    'member_id', v_member.id,
    'is_sharing', v_member.is_sharing,
    'status_note', v_member.status_note
  );
end;
$$;

-- 6. Ping another member in the same circle to request a fresh location
create or replace function public.ping_member(
  p_device_token text,
  p_target_member_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_caller public.members%rowtype;
  v_updated uuid;
begin
  select * into v_caller
  from public.members
  where device_token = p_device_token;

  if not found then
    raise exception 'Invalid or expired device session';
  end if;

  update public.members
  set
    ping_requested_at = now(),
    ping_requested_by = v_caller.display_name
  where id = p_target_member_id
    and circle_id = v_caller.circle_id
  returning id into v_updated;

  if v_updated is null then
    raise exception 'Member not found in your circle';
  end if;

  return jsonb_build_object('ok', true, 'target_member_id', v_updated);
end;
$$;

-- 7. Wave ("Anstupsen") another member in the same circle
create or replace function public.wave_member(
  p_device_token text,
  p_target_member_id uuid,
  p_emoji text default '👋'
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_caller public.members%rowtype;
  v_updated uuid;
  v_emoji text := coalesce(nullif(left(trim(p_emoji), 8), ''), '👋');
begin
  select * into v_caller
  from public.members
  where device_token = p_device_token;

  if not found then
    raise exception 'Invalid or expired device session';
  end if;

  update public.members
  set
    wave_emoji = v_emoji,
    wave_from = v_caller.display_name,
    wave_at = now()
  where id = p_target_member_id
    and circle_id = v_caller.circle_id
  returning id into v_updated;

  if v_updated is null then
    raise exception 'Member not found in your circle';
  end if;

  return jsonb_build_object('ok', true, 'target_member_id', v_updated, 'emoji', v_emoji);
end;
$$;

-- 8. Clear caller's incoming wave banner
create or replace function public.clear_my_wave(
  p_device_token text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  update public.members
  set
    wave_emoji = null,
    wave_from = null,
    wave_at = null
  where device_token = p_device_token;

  return jsonb_build_object('ok', true);
end;
$$;

-- 9. Saved places: list all places for caller's circle
create or replace function public.get_circle_places(
  p_device_token text
)
returns table (
  id uuid,
  circle_id uuid,
  owner_member_id uuid,
  name text,
  emoji text,
  lat double precision,
  lng double precision,
  radius_m integer,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_caller public.members%rowtype;
begin
  select * into v_caller
  from public.members m
  where m.device_token = p_device_token;

  if not found then
    raise exception 'Invalid or expired device session';
  end if;

  return query
  select
    p.id,
    p.circle_id,
    p.owner_member_id,
    p.name,
    p.emoji,
    p.lat,
    p.lng,
    p.radius_m,
    p.created_at
  from public.places p
  where p.circle_id = v_caller.circle_id
  order by p.created_at asc;
end;
$$;

-- 10. Saved places: create or update a place
create or replace function public.upsert_place(
  p_device_token text,
  p_name text,
  p_emoji text,
  p_lat double precision,
  p_lng double precision,
  p_radius_m integer default 120,
  p_personal boolean default false,
  p_place_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_caller public.members%rowtype;
  v_name text := trim(coalesce(p_name, ''));
  v_emoji text := coalesce(nullif(left(trim(p_emoji), 8), ''), '📍');
  v_radius integer := greatest(40, least(1000, coalesce(p_radius_m, 120)));
  v_owner uuid;
  v_place public.places%rowtype;
begin
  select * into v_caller
  from public.members
  where device_token = p_device_token;

  if not found then
    raise exception 'Invalid or expired device session';
  end if;

  if char_length(v_name) < 1 or char_length(v_name) > 40 then
    raise exception 'Place name must be between 1 and 40 characters';
  end if;

  if p_lat is null or p_lng is null or p_lat < -90 or p_lat > 90 or p_lng < -180 or p_lng > 180 then
    raise exception 'Invalid place coordinates';
  end if;

  v_owner := case when coalesce(p_personal, false) then v_caller.id else null end;

  if p_place_id is not null then
    update public.places
    set
      name = v_name,
      emoji = v_emoji,
      lat = p_lat,
      lng = p_lng,
      radius_m = v_radius,
      owner_member_id = v_owner
    where id = p_place_id
      and circle_id = v_caller.circle_id
    returning * into v_place;

    if not found then
      raise exception 'Place not found in your circle';
    end if;
  else
    insert into public.places (circle_id, owner_member_id, name, emoji, lat, lng, radius_m)
    values (v_caller.circle_id, v_owner, v_name, v_emoji, p_lat, p_lng, v_radius)
    returning * into v_place;
  end if;

  return to_jsonb(v_place);
end;
$$;

-- 11. Saved places: delete a place in caller's circle
create or replace function public.delete_place(
  p_device_token text,
  p_place_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_caller public.members%rowtype;
begin
  select * into v_caller
  from public.members
  where device_token = p_device_token;

  if not found then
    raise exception 'Invalid or expired device session';
  end if;

  delete from public.places
  where id = p_place_id
    and circle_id = v_caller.circle_id;

  return jsonb_build_object('ok', true);
end;
$$;

-- 12. Save or remove Web Push subscription for caller
create or replace function public.save_push_subscription(
  p_device_token text,
  p_subscription jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  update public.members
  set push_subscription = p_subscription
  where device_token = p_device_token;

  if not found then
    raise exception 'Invalid or expired device session';
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

-- 13. Leave circle (and clean up empty circles automatically)
create or replace function public.leave_circle(
  p_device_token text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_member public.members%rowtype;
begin
  delete from public.members
  where device_token = p_device_token
  returning * into v_member;

  if not found then
    return jsonb_build_object('ok', true, 'removed', false);
  end if;

  if not exists (select 1 from public.members where circle_id = v_member.circle_id) then
    delete from public.circles where id = v_member.circle_id;
  end if;

  return jsonb_build_object('ok', true, 'removed', true);
end;
$$;

-- Explicitly revoke default execute on internal helpers and grant RPCs
revoke all on function public._hash_invite_code(text) from public, anon, authenticated;
revoke all on function public._new_device_token() from public, anon, authenticated;

grant execute on function public.create_circle(text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.join_circle(text, text, text, text, text) to anon, authenticated;
grant execute on function public.get_circle_members(text) to anon, authenticated;
grant execute on function public.update_my_location(text, double precision, double precision, double precision, double precision, double precision, integer, boolean, text) to anon, authenticated;
grant execute on function public.update_my_profile(text, text, text, text, boolean, text) to anon, authenticated;
grant execute on function public.ping_member(text, uuid) to anon, authenticated;
grant execute on function public.wave_member(text, uuid, text) to anon, authenticated;
grant execute on function public.clear_my_wave(text) to anon, authenticated;
grant execute on function public.get_circle_places(text) to anon, authenticated;
grant execute on function public.upsert_place(text, text, text, double precision, double precision, integer, boolean, uuid) to anon, authenticated;
grant execute on function public.delete_place(text, uuid) to anon, authenticated;
grant execute on function public.save_push_subscription(text, jsonb) to anon, authenticated;
grant execute on function public.leave_circle(text) to anon, authenticated;
