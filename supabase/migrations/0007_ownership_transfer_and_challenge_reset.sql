-- Safe ownership transfer via live Player Card verification + 30-day cooldown Challenge Reset.

alter table public.public_snapshots
  add column if not exists challenge_reset_at timestamptz;

-- 1) Allow issuing a Player Card verification challenge even if another account previously verified this PUUID
--    (actual ownership transfer happens only AFTER passing live Player Card check in complete_riot_verification).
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
    now() + interval '24 hours',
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

revoke all on function public.issue_riot_verification_challenge(text, text, text, text, text, text) from public, anon;
grant execute on function public.issue_riot_verification_challenge(text, text, text, text, text, text) to authenticated;

-- 2) Replace complete_riot_verification cleanly (supports ownership transfer & optional fresh challenge start)
drop function if exists public.complete_riot_verification(text, text, text, text, text, text);

create or replace function public.complete_riot_verification(
  p_server_secret text,
  p_puuid text,
  p_riot_name text,
  p_riot_tag text,
  p_region text,
  p_slug text,
  p_reset_challenge boolean default false,
  p_today_date text default ''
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
  v_today text := case
    when trim(coalesce(p_today_date, '')) ~ '^\d{4}-\d{2}-\d{2}$' then trim(p_today_date)
    else to_char(now() at time zone 'UTC', 'YYYY-MM-DD')
  end;
  v_want_reset boolean := coalesce(p_reset_challenge, false);
  v_prev record;
  v_prev_suffix text;
  v_prev_slug text;
  v_existing public.public_snapshots%rowtype;
  v_start_date text;
  v_saved public.public_snapshots%rowtype;
begin
  perform private.assert_server_secret(p_server_secret);

  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  if v_slug !~ '^[a-z0-9][a-z0-9_-]{2,29}$' then
    v_slug := 'agent-' || v_suffix;
  end if;

  -- Transfer verified Riot ownership away from any previous owner before claiming idx_public_snapshots_verified_puuid
  for v_prev in
    select ps.user_id, ps.slug
    from public.public_snapshots ps
    where ps.verified_puuid = v_puuid
      and ps.is_verified = true
      and ps.user_id <> v_uid
  loop
    v_prev_suffix := left(replace(v_prev.user_id::text, '-', ''), 4);
    v_prev_slug := left(coalesce(nullif(v_prev.slug, ''), 'agent'), 24) || '-' || v_prev_suffix;
    if v_prev_slug = v_slug or exists (
      select 1 from public.public_snapshots ps2
      where ps2.slug = v_prev_slug and ps2.user_id <> v_prev.user_id
    ) then
      v_prev_slug := 'agent-' || left(replace(v_prev.user_id::text, '-', ''), 8);
    end if;

    update public.public_snapshots
    set
      is_verified = false,
      is_public = false,
      verified_puuid = null,
      verified_riot_id = '',
      verified_at = null,
      slug = case when slug = v_slug then v_prev_slug else slug end
    where user_id = v_prev.user_id;
  end loop;

  delete from public.riot_verification_challenges c
  where c.user_id = v_uid;

  select * into v_existing
  from public.public_snapshots ps
  where ps.user_id = v_uid;

  if exists (
    select 1 from public.public_snapshots ps
    where ps.slug = v_slug and ps.user_id <> v_uid
  ) then
    v_slug := left(v_slug, 24) || '-' || v_suffix;
  end if;

  if v_want_reset then
    v_start_date := v_today;
  else
    v_start_date := coalesce(nullif(v_existing.challenge_start_date, ''), v_today);
  end if;

  insert into public.public_snapshots (
    user_id, slug, display_name, is_public,
    is_verified, verified_puuid, verified_riot_id, verified_region, verified_at,
    challenge_start_date, challenge_reset_at
  )
  values (
    v_uid, v_slug, v_display, false,
    true, v_puuid, v_display, v_region, now(),
    v_start_date,
    case when v_want_reset then now() else null end
  )
  on conflict (user_id) do update set
    slug = excluded.slug,
    display_name = excluded.display_name,
    is_verified = true,
    verified_puuid = excluded.verified_puuid,
    verified_riot_id = excluded.verified_riot_id,
    verified_region = excluded.verified_region,
    verified_at = now(),
    challenge_start_date = case
      when v_want_reset then v_start_date
      else coalesce(nullif(public.public_snapshots.challenge_start_date, ''), v_start_date)
    end,
    challenge_reset_at = case
      when v_want_reset then now()
      else public.public_snapshots.challenge_reset_at
    end,
    current_streak = case when v_want_reset then 0 else public.public_snapshots.current_streak end,
    best_streak = case when v_want_reset then 0 else public.public_snapshots.best_streak end,
    total_goal_days = case when v_want_reset then 0 else public.public_snapshots.total_goal_days end,
    badges = case when v_want_reset then '[]'::jsonb else public.public_snapshots.badges end
  returning * into v_saved;

  return v_saved;
end;
$$;

revoke all on function public.complete_riot_verification(text, text, text, text, text, text, boolean, text) from public, anon;
grant execute on function public.complete_riot_verification(text, text, text, text, text, text, boolean, text) to authenticated;

-- 3) Verified-owner Challenge Reset RPC with 30-day cooldown
create or replace function public.reset_challenge_progress(
  p_server_secret text,
  p_new_start_date text
)
returns public.public_snapshots
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.public_snapshots%rowtype;
  v_new_start text := case
    when trim(coalesce(p_new_start_date, '')) ~ '^\d{4}-\d{2}-\d{2}$' then trim(p_new_start_date)
    else to_char(now() at time zone 'UTC', 'YYYY-MM-DD')
  end;
begin
  perform private.assert_server_secret(p_server_secret);

  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  select * into v_row
  from public.public_snapshots ps
  where ps.user_id = v_uid;

  if not found or not coalesce(v_row.is_verified, false) then
    raise exception 'VERIFICATION_REQUIRED';
  end if;

  if v_row.challenge_reset_at is not null and v_row.challenge_reset_at > now() - interval '30 days' then
    raise exception 'RESET_COOLDOWN_ACTIVE';
  end if;

  update public.public_snapshots
  set
    challenge_start_date = v_new_start,
    challenge_reset_at = now(),
    current_streak = 0,
    best_streak = 0,
    total_goal_days = 0,
    badges = '[]'::jsonb
  where user_id = v_uid
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.reset_challenge_progress(text, text) from public, anon;
grant execute on function public.reset_challenge_progress(text, text) to authenticated;
