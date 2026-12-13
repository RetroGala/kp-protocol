-- KP // PROTOCOL: Upgrade Server-Side Background Sync to 3-Minute Cadence via pg_cron + pg_net
-- Users with their own HenrikDev API key are checked every 3 minutes even while closed;
-- users without a personal API key stay strictly disabled.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Upgrade any existing accounts still configured on the legacy 15-minute cadence to 3 minutes
update public.valorant_accounts a
set settings = jsonb_set(coalesce(a.settings, '{}'::jsonb), '{autoSyncMinutes}', '3'::jsonb, true)
where coalesce(a.settings->>'autoSyncMinutes', '') = '15'
  and exists (
    select 1 from public.user_profiles u
    where u.user_id = a.user_id
      and coalesce(nullif(trim(a.settings->>'apiKey'), ''), nullif(trim(u.shared_api_key), ''), '') <> ''
  );

-- Keep execution audit table bounded (prune rows older than 7 days on new claim)
create or replace function public.bg_claim_schedule_execution(
  p_server_secret text,
  p_execution_id text,
  p_schedule_name text,
  p_scheduled_at timestamptz default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id text := trim(coalesce(p_execution_id, ''));
  v_rows int := 0;
begin
  perform private.assert_server_secret(p_server_secret);

  if v_id = '' then
    return false;
  end if;

  delete from private.schedule_executions
  where started_at < now() - interval '7 days';

  insert into private.schedule_executions (execution_id, schedule_name, scheduled_at, status)
  values (v_id, coalesce(nullif(trim(p_schedule_name), ''), 'kp_protocol_bg_sync_3m'), p_scheduled_at, 'running')
  on conflict (execution_id) do nothing;

  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;

-- Update due-accounts query for 3-minute / 5-minute / 10-minute intervals (strict personal API key required)
create or replace function public.bg_list_due_accounts(
  p_server_secret text,
  p_limit integer default 25
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lim integer := least(greatest(coalesce(p_limit, 25), 1), 50);
  v_result jsonb := '[]'::jsonb;
begin
  perform private.assert_server_secret(p_server_secret);

  select coalesce(jsonb_agg(item), '[]'::jsonb)
  into v_result
  from (
    select jsonb_build_object(
      'user_id', a.user_id,
      'account_id', a.id,
      'label', a.label,
      'lang', coalesce(u.lang, 'tr'),
      'riot_name', a.riot_name,
      'riot_tag', a.riot_tag,
      'region', coalesce(nullif(a.region, ''), 'eu'),
      'riot_puuid', a.riot_puuid,
      'api_key', coalesce(nullif(trim(a.settings->>'apiKey'), ''), nullif(trim(u.shared_api_key), ''), ''),
      'settings', a.settings,
      'tz_offset_minutes', a.tz_offset_minutes,
      'last_bg_sync_at', a.last_bg_sync_at,
      'last_bg_match_id', a.last_bg_match_id,
      'last_discord_goal_date', a.last_discord_goal_date,
      'last_discord_stoploss_date', a.last_discord_stoploss_date,
      'is_verified', coalesce(ps.is_verified, false),
      'verified_riot_id', coalesce(ps.verified_riot_id, ''),
      'verified_region', coalesce(ps.verified_region, ''),
      'challenge_start_date', coalesce(ps.challenge_start_date, ''),
      'is_public', coalesce(ps.is_public, false),
      'existing_match_ids', (
        select coalesce(jsonb_agg(mid), '[]'::jsonb)
        from (
          select m.match_id as mid
          from public.matches m
          where m.user_id = a.user_id
            and m.account_id = a.id
            and m.match_id is not null
          order by m.date_key desc, m.time_str desc, m.created_at desc
          limit 40
        ) em
      ),
      'recent_matches', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', m.id,
          'match_id', m.match_id,
          'date_key', m.date_key,
          'time_str', m.time_str,
          'kp', m.kp,
          'result', m.result,
          'map', m.map,
          'agent', m.agent,
          'score', m.score,
          'kda', m.kda
        )), '[]'::jsonb)
        from public.matches m
        where m.user_id = a.user_id
          and m.account_id = a.id
          and m.date_key >= to_char((now() - interval '3 days') at time zone 'UTC', 'YYYY-MM-DD')
      )
    ) as item
    from public.valorant_accounts a
    join public.user_profiles u on u.user_id = a.user_id
    left join public.public_snapshots ps on ps.user_id = a.user_id
    where a.is_demo_mode = false
      and coalesce(a.riot_name, '') <> ''
      and coalesce(a.riot_tag, '') <> ''
      and coalesce(nullif(trim(a.settings->>'apiKey'), ''), nullif(trim(u.shared_api_key), ''), '') <> ''
      and (case when (a.settings->>'autoSyncMinutes') ~ '^\d+$' then (a.settings->>'autoSyncMinutes')::int else 0 end) > 0
      and (
        a.last_bg_sync_at is null
        or a.last_bg_sync_at <= now() - make_interval(
          secs => greatest(
            150,
            least(
              case when (a.settings->>'autoSyncMinutes') ~ '^\d+$' then (a.settings->>'autoSyncMinutes')::int else 3 end,
              10
            ) * 60 - 30
          )
        )
      )
    order by a.last_bg_sync_at asc nulls first
    limit v_lim
  ) sub;

  return v_result;
end;
$$;

-- Internal pg_cron trigger helper: skips HTTP call when zero accounts are due
create or replace function private.trigger_background_sync_3m()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret text;
  v_has_due boolean := false;
  v_req_id bigint;
begin
  select s.value into v_secret
  from private.app_secrets s
  where s.key = 'kp_server_secret';

  if coalesce(v_secret, '') = '' then
    return null;
  end if;

  select exists (
    select 1
    from public.valorant_accounts a
    join public.user_profiles u on u.user_id = a.user_id
    where a.is_demo_mode = false
      and coalesce(a.riot_name, '') <> ''
      and coalesce(a.riot_tag, '') <> ''
      and coalesce(nullif(trim(a.settings->>'apiKey'), ''), nullif(trim(u.shared_api_key), ''), '') <> ''
      and (case when (a.settings->>'autoSyncMinutes') ~ '^\d+$' then (a.settings->>'autoSyncMinutes')::int else 0 end) > 0
      and (
        a.last_bg_sync_at is null
        or a.last_bg_sync_at <= now() - make_interval(
          secs => greatest(
            150,
            least(
              case when (a.settings->>'autoSyncMinutes') ~ '^\d+$' then (a.settings->>'autoSyncMinutes')::int else 3 end,
              10
            ) * 60 - 30
          )
        )
      )
  ) into v_has_due;

  if not v_has_due then
    return null;
  end if;

  select net.http_post(
    url := 'https://kp-protocol.vercel.app/api/background-sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-kp-server-secret', v_secret
    ),
    body := jsonb_build_object(
      'executionId', 'pgcron_' || to_char(now() at time zone 'UTC', 'YYYYMMDDHH24MI'),
      'name', 'kp_protocol_bg_sync_3m',
      'scheduledAt', now()
    ),
    timeout_milliseconds := 30000
  ) into v_req_id;

  return v_req_id;
end;
$$;

revoke all on function private.trigger_background_sync_3m() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule('kp_protocol_bg_sync_3m');
exception when others then
  null;
end;
$$;

select cron.schedule(
  'kp_protocol_bg_sync_3m',
  '*/3 * * * *',
  $$select private.trigger_background_sync_3m();$$
);
