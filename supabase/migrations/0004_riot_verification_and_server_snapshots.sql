-- KP // PROTOCOL: Player Card Riot Ownership Verification, 1-PUUID=1-User Lock,
-- Verified-Only Leaderboard, & Tamper-Proof Server-Side Snapshot Updates

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.app_secrets (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
revoke all on table private.app_secrets from public, anon, authenticated;

create or replace function private.assert_server_secret(p_secret text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expected text;
begin
  select s.value into v_expected
  from private.app_secrets s
  where s.key = 'kp_server_secret';

  if v_expected is null or coalesce(p_secret, '') = '' or p_secret <> v_expected then
    raise exception 'FORBIDDEN_SERVER_CALL';
  end if;
end;
$$;

revoke all on function private.assert_server_secret(text) from public, anon, authenticated;

-- Extend public_snapshots with verification ownership & immutable challenge anchor
alter table public.public_snapshots
  add column if not exists is_verified boolean not null default false,
  add column if not exists verified_puuid text,
  add column if not exists verified_riot_id text not null default '',
  add column if not exists verified_region text not null default 'eu',
  add column if not exists verified_at timestamptz,
  add column if not exists challenge_start_date text not null default '';

-- Hide legacy unverified rows from Top 10 and public URLs until verified
update public.public_snapshots
set is_public = false
where is_verified = false and is_public = true;

-- Enforce 1 Verified Valorant Account (PUUID) = 1 KP // PROTOCOL Account
create unique index if not exists idx_public_snapshots_verified_puuid
  on public.public_snapshots (verified_puuid)
  where is_verified = true and verified_puuid is not null;

-- Optimized partial index for Top 10 Most Active & search queries
create index if not exists idx_public_snapshots_top_verified
  on public.public_snapshots (month_played_days desc, week_kp desc, updated_at desc)
  where is_public = true and is_verified = true;

-- Player Card Verification Challenges (1 active challenge per user)
create table if not exists public.riot_verification_challenges (
  user_id uuid primary key references auth.users(id) on delete cascade,
  puuid text not null,
  riot_name text not null,
  riot_tag text not null,
  region text not null default 'eu',
  required_card_id text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.riot_verification_challenges enable row level security;
revoke all on table public.riot_verification_challenges from anon, authenticated;
grant select on public.riot_verification_challenges to authenticated;

drop policy if exists "challenges_select_own" on public.riot_verification_challenges;
create policy "challenges_select_own"
  on public.riot_verification_challenges for select to authenticated
  using ((select auth.uid()) = user_id);

-- Lock down public_snapshots against direct client inserts/updates (F12 tamper protection)
drop policy if exists "public_snapshots_insert_own" on public.public_snapshots;
drop policy if exists "public_snapshots_update_own" on public.public_snapshots;
revoke insert, update on public.public_snapshots from authenticated;

drop policy if exists "public_snapshots_select_anon" on public.public_snapshots;
create policy "public_snapshots_select_anon"
  on public.public_snapshots for select to anon
  using (is_public = true and is_verified = true);

drop policy if exists "public_snapshots_select_auth" on public.public_snapshots;
create policy "public_snapshots_select_auth"
  on public.public_snapshots for select to authenticated
  using (
    (is_public = true and is_verified = true)
    or (select auth.uid()) = user_id
    or public.shares_squad_with(user_id)
  );

-- RPC 1: Issue Player Card challenge (server-only via KP_SERVER_SECRET)
create or replace function public.issue_riot_verification_challenge(
  p_server_secret text,
  p_puuid text,
  p_riot_name text,
  p_riot_tag text,
  p_region text,
  p_required_card_id text
)
returns public.riot_verification_challenges
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_puuid text := trim(coalesce(p_puuid, ''));
  v_row public.riot_verification_challenges%rowtype;
begin
  perform private.assert_server_secret(p_server_secret);

  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  if v_puuid = '' or trim(coalesce(p_required_card_id, '')) = '' then
    raise exception 'INVALID_CHALLENGE_INPUT';
  end if;

  if exists (
    select 1
    from public.public_snapshots ps
    where ps.verified_puuid = v_puuid
      and ps.is_verified = true
      and ps.user_id <> v_uid
  ) then
    raise exception 'PUUID_ALREADY_CLAIMED';
  end if;

  insert into public.riot_verification_challenges (
    user_id, puuid, riot_name, riot_tag, region, required_card_id, expires_at, created_at
  )
  values (
    v_uid,
    v_puuid,
    trim(coalesce(p_riot_name, '')),
    trim(coalesce(p_riot_tag, '')),
    lower(trim(coalesce(nullif(p_region, ''), 'eu'))),
    trim(p_required_card_id),
    now() + interval '15 minutes',
    now()
  )
  on conflict (user_id) do update set
    puuid = excluded.puuid,
    riot_name = excluded.riot_name,
    riot_tag = excluded.riot_tag,
    region = excluded.region,
    required_card_id = excluded.required_card_id,
    expires_at = excluded.expires_at,
    created_at = excluded.created_at
  returning * into v_row;

  return v_row;
end;
$$;

-- RPC 2: Complete Player Card verification (server-only via KP_SERVER_SECRET)
create or replace function public.complete_riot_verification(
  p_server_secret text,
  p_puuid text,
  p_riot_name text,
  p_riot_tag text,
  p_region text,
  p_slug text
)
returns public.public_snapshots
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_puuid text := trim(coalesce(p_puuid, ''));
  v_name text := trim(coalesce(p_riot_name, ''));
  v_tag text := trim(coalesce(p_riot_tag, ''));
  v_region text := lower(trim(coalesce(nullif(p_region, ''), 'eu')));
  v_display text := left(v_name || '#' || v_tag, 48);
  v_suffix text := left(replace(v_uid::text, '-', ''), 4);
  v_slug text := lower(trim(coalesce(p_slug, '')));
  v_existing public.public_snapshots%rowtype;
  v_start_date text;
  v_saved public.public_snapshots%rowtype;
begin
  perform private.assert_server_secret(p_server_secret);

  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  if exists (
    select 1
    from public.public_snapshots ps
    where ps.verified_puuid = v_puuid
      and ps.is_verified = true
      and ps.user_id <> v_uid
  ) then
    raise exception 'PUUID_ALREADY_CLAIMED';
  end if;

  delete from public.riot_verification_challenges c
  where c.user_id = v_uid;

  select * into v_existing
  from public.public_snapshots ps
  where ps.user_id = v_uid;

  v_start_date := coalesce(
    nullif(v_existing.challenge_start_date, ''),
    to_char(now() at time zone 'UTC', 'YYYY-MM-DD')
  );

  if v_existing.user_id is not null and v_existing.slug <> '' then
    v_slug := v_existing.slug;
  end if;
  if v_slug !~ '^[a-z0-9][a-z0-9_-]{2,29}$' then
    v_slug := 'agent-' || v_suffix;
  end if;
  if exists (
    select 1 from public.public_snapshots ps
    where ps.slug = v_slug and ps.user_id <> v_uid
  ) then
    v_slug := left(v_slug, 24) || '-' || v_suffix;
  end if;

  insert into public.public_snapshots (
    user_id, slug, display_name, is_public,
    is_verified, verified_puuid, verified_riot_id, verified_region, verified_at, challenge_start_date
  )
  values (
    v_uid, v_slug, v_display, false,
    true, v_puuid, v_display, v_region, now(), v_start_date
  )
  on conflict (user_id) do update set
    display_name = excluded.display_name,
    is_verified = true,
    verified_puuid = excluded.verified_puuid,
    verified_riot_id = excluded.verified_riot_id,
    verified_region = excluded.verified_region,
    verified_at = now(),
    challenge_start_date = coalesce(nullif(public.public_snapshots.challenge_start_date, ''), v_start_date)
  returning * into v_saved;

  return v_saved;
end;
$$;

-- RPC 3: Server-computed snapshot upsert (server-only via KP_SERVER_SECRET)
create or replace function public.server_upsert_public_snapshot(
  p_server_secret text,
  p_payload jsonb
)
returns public.public_snapshots
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_existing public.public_snapshots%rowtype;
  v_suffix text := left(replace(v_uid::text, '-', ''), 4);
  v_slug text;
  v_display text;
  v_is_verified boolean;
  v_is_public boolean;
  v_start_date text;
  v_saved public.public_snapshots%rowtype;
begin
  perform private.assert_server_secret(p_server_secret);

  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  select * into v_existing
  from public.public_snapshots ps
  where ps.user_id = v_uid;

  v_is_verified := coalesce(v_existing.is_verified, false);
  v_is_public := case
    when v_is_verified then coalesce((p_payload->>'is_public')::boolean, coalesce(v_existing.is_public, false))
    else false
  end;

  v_start_date := coalesce(
    nullif(v_existing.challenge_start_date, ''),
    nullif(trim(coalesce(p_payload->>'challenge_start_date', '')), ''),
    to_char(now() at time zone 'UTC', 'YYYY-MM-DD')
  );

  v_slug := coalesce(
    nullif(v_existing.slug, ''),
    lower(trim(coalesce(p_payload->>'slug', '')))
  );
  if v_slug !~ '^[a-z0-9][a-z0-9_-]{2,29}$' then
    v_slug := 'agent-' || v_suffix;
  end if;
  if exists (
    select 1 from public.public_snapshots ps
    where ps.slug = v_slug and ps.user_id <> v_uid
  ) then
    v_slug := left(v_slug, 24) || '-' || v_suffix;
  end if;

  v_display := left(
    coalesce(
      nullif(v_existing.verified_riot_id, ''),
      nullif(trim(coalesce(p_payload->>'display_name', '')), ''),
      'KP Agent'
    ),
    48
  );

  insert into public.public_snapshots (
    user_id, slug, display_name, is_public,
    current_rank_id, current_kp, target_rank_id, daily_goal,
    today_kp, today_goal_hit,
    week_kp, week_wins, week_losses, week_goal_days,
    month_kp, month_goal_days, month_played_days,
    current_streak, best_streak, total_goal_days,
    best_agent, best_map, recent_days, badges,
    is_verified, verified_puuid, verified_riot_id, verified_region, verified_at, challenge_start_date
  )
  values (
    v_uid, v_slug, v_display, v_is_public,
    coalesce((p_payload->>'current_rank_id')::integer, 19),
    greatest(0, coalesce((p_payload->>'current_kp')::integer, 0)),
    coalesce((p_payload->>'target_rank_id')::integer, 21),
    greatest(1, coalesce((p_payload->>'daily_goal')::integer, 25)),
    coalesce((p_payload->>'today_kp')::integer, 0),
    coalesce((p_payload->>'today_goal_hit')::boolean, false),
    coalesce((p_payload->>'week_kp')::integer, 0),
    greatest(0, coalesce((p_payload->>'week_wins')::integer, 0)),
    greatest(0, coalesce((p_payload->>'week_losses')::integer, 0)),
    greatest(0, coalesce((p_payload->>'week_goal_days')::integer, 0)),
    coalesce((p_payload->>'month_kp')::integer, 0),
    greatest(0, coalesce((p_payload->>'month_goal_days')::integer, 0)),
    greatest(0, coalesce((p_payload->>'month_played_days')::integer, 0)),
    greatest(0, coalesce((p_payload->>'current_streak')::integer, 0)),
    greatest(0, coalesce((p_payload->>'best_streak')::integer, 0)),
    greatest(0, coalesce((p_payload->>'total_goal_days')::integer, 0)),
    coalesce(p_payload->>'best_agent', ''),
    coalesce(p_payload->>'best_map', ''),
    coalesce(p_payload->'recent_days', '[]'::jsonb),
    coalesce(p_payload->'badges', '[]'::jsonb),
    v_is_verified,
    v_existing.verified_puuid,
    coalesce(v_existing.verified_riot_id, ''),
    coalesce(nullif(v_existing.verified_region, ''), 'eu'),
    v_existing.verified_at,
    v_start_date
  )
  on conflict (user_id) do update set
    display_name = excluded.display_name,
    is_public = case when public.public_snapshots.is_verified then excluded.is_public else false end,
    current_rank_id = excluded.current_rank_id,
    current_kp = excluded.current_kp,
    target_rank_id = excluded.target_rank_id,
    daily_goal = excluded.daily_goal,
    today_kp = excluded.today_kp,
    today_goal_hit = excluded.today_goal_hit,
    week_kp = excluded.week_kp,
    week_wins = excluded.week_wins,
    week_losses = excluded.week_losses,
    week_goal_days = excluded.week_goal_days,
    month_kp = excluded.month_kp,
    month_goal_days = excluded.month_goal_days,
    month_played_days = excluded.month_played_days,
    current_streak = excluded.current_streak,
    best_streak = excluded.best_streak,
    total_goal_days = excluded.total_goal_days,
    best_agent = excluded.best_agent,
    best_map = excluded.best_map,
    recent_days = excluded.recent_days,
    badges = excluded.badges,
    challenge_start_date = coalesce(nullif(public.public_snapshots.challenge_start_date, ''), excluded.challenge_start_date)
  returning * into v_saved;

  return v_saved;
end;
$$;

-- RPC 4: Client-callable preference update (handle slug & public toggle; strictly blocks unverified publish)
create or replace function public.update_public_profile_prefs(
  p_slug text,
  p_is_public boolean
)
returns public.public_snapshots
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_slug text := lower(trim(coalesce(p_slug, '')));
  v_want_public boolean := coalesce(p_is_public, false);
  v_row public.public_snapshots%rowtype;
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  if v_slug !~ '^[a-z0-9][a-z0-9_-]{2,29}$' then
    raise exception 'INVALID_SLUG';
  end if;

  select * into v_row
  from public.public_snapshots ps
  where ps.user_id = v_uid;

  if not found then
    raise exception 'SNAPSHOT_NOT_READY';
  end if;

  if v_want_public and not coalesce(v_row.is_verified, false) then
    raise exception 'VERIFICATION_REQUIRED';
  end if;

  update public.public_snapshots
  set
    slug = v_slug,
    is_public = case when coalesce(is_verified, false) then v_want_public else false end
  where user_id = v_uid
  returning * into v_row;

  return v_row;
end;
$$;

-- RPC 5: Revoke Riot verification when switching Riot ID
create or replace function public.revoke_riot_verification()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  delete from public.riot_verification_challenges c
  where c.user_id = v_uid;

  update public.public_snapshots
  set
    is_verified = false,
    is_public = false,
    verified_puuid = null,
    verified_riot_id = '',
    verified_at = null
  where user_id = v_uid;

  return true;
end;
$$;

-- Permissions on RPCs
revoke all on function public.issue_riot_verification_challenge(text, text, text, text, text, text) from public, anon;
grant execute on function public.issue_riot_verification_challenge(text, text, text, text, text, text) to authenticated;

revoke all on function public.complete_riot_verification(text, text, text, text, text, text) from public, anon;
grant execute on function public.complete_riot_verification(text, text, text, text, text, text) to authenticated;

revoke all on function public.server_upsert_public_snapshot(text, jsonb) from public, anon;
grant execute on function public.server_upsert_public_snapshot(text, jsonb) to authenticated;

revoke all on function public.update_public_profile_prefs(text, boolean) from public, anon;
grant execute on function public.update_public_profile_prefs(text, boolean) to authenticated;

revoke all on function public.revoke_riot_verification() from public, anon;
grant execute on function public.revoke_riot_verification() to authenticated;
