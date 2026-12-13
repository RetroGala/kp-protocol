-- Lock public profile URL slugs strictly to each player's Riot ID (no custom handle editing).

-- 1) Verification always sets the canonical Riot ID slug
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
    slug = excluded.slug,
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

-- 2) Server snapshot upsert always aligns slug with the server-computed Riot ID slug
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
    nullif(lower(trim(coalesce(p_payload->>'slug', ''))), ''),
    nullif(v_existing.slug, '')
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
    slug = excluded.slug,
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

-- 3) Client-callable preference update: only toggles visibility; slug stays locked to Riot ID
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
  v_want_public boolean := coalesce(p_is_public, false);
  v_row public.public_snapshots%rowtype;
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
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
    is_public = case when coalesce(is_verified, false) then v_want_public else false end
  where user_id = v_uid
  returning * into v_row;

  return v_row;
end;
$$;

-- 4) Safe idempotent backfill of existing rows containing a Riot ID (#)
do $$
declare
  r record;
  v_source text;
  v_suffix text;
  v_new_slug text;
begin
  for r in
    select user_id, slug, verified_riot_id, display_name
    from public.public_snapshots
    where coalesce(nullif(verified_riot_id, ''), display_name) like '%#%'
  loop
    v_source := coalesce(nullif(r.verified_riot_id, ''), r.display_name);
    v_suffix := left(replace(r.user_id::text, '-', ''), 4);
    v_new_slug := lower(regexp_replace(trim(v_source), '[^a-zA-Z0-9]+', '-', 'g'));
    v_new_slug := trim(both '-' from v_new_slug);
    v_new_slug := left(v_new_slug, 29);
    v_new_slug := trim(both '-' from v_new_slug);

    if v_new_slug !~ '^[a-z0-9][a-z0-9_-]{2,29}$' then
      v_new_slug := 'agent-' || v_suffix;
    end if;

    if exists (
      select 1
      from public.public_snapshots ps
      where ps.slug = v_new_slug
        and ps.user_id <> r.user_id
    ) then
      v_new_slug := left(v_new_slug, 24) || '-' || v_suffix;
    end if;

    update public.public_snapshots
    set slug = v_new_slug
    where user_id = r.user_id
      and slug <> v_new_slug;
  end loop;
end;
$$;
