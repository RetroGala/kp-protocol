-- KP // PROTOCOL: Server-Side Background Sync (Vercel Schedules -> Supabase RPCs)
-- Tracks schedule idempotency, background sync cursors/notification dedupe, and server-side updates.

create table if not exists private.schedule_executions (
  execution_id text primary key,
  schedule_name text not null,
  scheduled_at timestamptz,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  processed_count integer not null default 0,
  synced_matches integer not null default 0,
  notifications_sent integer not null default 0,
  status text not null default 'running',
  error_summary text not null default ''
);

revoke all on table private.schedule_executions from public, anon, authenticated;

alter table public.valorant_accounts
  add column if not exists last_bg_sync_at timestamptz,
  add column if not exists last_bg_sync_status text not null default '',
  add column if not exists last_bg_sync_error text not null default '',
  add column if not exists last_bg_match_id text,
  add column if not exists last_discord_goal_date text not null default '',
  add column if not exists last_discord_stoploss_date text not null default '',
  add column if not exists tz_offset_minutes integer not null default -180;

create index if not exists idx_valorant_accounts_bg_sync_due
  on public.valorant_accounts (last_bg_sync_at asc nulls first)
  where is_demo_mode = false and riot_name <> '' and riot_tag <> '';

-- RPC 1: Idempotency claim for a Vercel Schedule executionId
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

  insert into private.schedule_executions (execution_id, schedule_name, scheduled_at, status)
  values (v_id, coalesce(nullif(trim(p_schedule_name), ''), 'background-sync'), p_scheduled_at, 'running')
  on conflict (execution_id) do nothing;

  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;

-- RPC 2: Finalize execution audit log
create or replace function public.bg_finish_schedule_execution(
  p_server_secret text,
  p_execution_id text,
  p_processed integer default 0,
  p_synced_matches integer default 0,
  p_notifications integer default 0,
  p_status text default 'ok',
  p_error text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.assert_server_secret(p_server_secret);

  update private.schedule_executions
  set
    finished_at = now(),
    processed_count = greatest(0, coalesce(p_processed, 0)),
    synced_matches = greatest(0, coalesce(p_synced_matches, 0)),
    notifications_sent = greatest(0, coalesce(p_notifications, 0)),
    status = coalesce(nullif(trim(p_status), ''), 'ok'),
    error_summary = left(coalesce(p_error, ''), 1000)
  where execution_id = trim(coalesce(p_execution_id, ''));
end;
$$;

-- RPC 3: Fetch due accounts that have a personal HenrikDev API key & background auto-sync enabled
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
          mins => greatest(
            10,
            (case when (a.settings->>'autoSyncMinutes') ~ '^\d+$' then (a.settings->>'autoSyncMinutes')::int else 15 end) - 2
          )
        )
      )
    order by a.last_bg_sync_at asc nulls first
    limit v_lim
  ) sub;

  return v_result;
end;
$$;

-- RPC 4: Apply new synced matches, account settings/rank patch, notification markers, and optional verified snapshot
create or replace function public.bg_apply_account_sync(
  p_server_secret text,
  p_user_id uuid,
  p_account_id text,
  p_new_matches jsonb default '[]'::jsonb,
  p_settings_patch jsonb default '{}'::jsonb,
  p_riot_puuid text default null,
  p_latest_match_id text default null,
  p_status text default 'ok',
  p_error text default '',
  p_discord_goal_date text default null,
  p_discord_stoploss_date text default null,
  p_snapshot_payload jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_match_id text;
  v_row_id text;
  v_inserted integer := 0;
  v_rc integer := 0;
begin
  perform private.assert_server_secret(p_server_secret);

  if p_user_id is null or coalesce(trim(p_account_id), '') = '' then
    raise exception 'INVALID_ACCOUNT_TARGET';
  end if;

  if p_new_matches is not null and jsonb_typeof(p_new_matches) = 'array' then
    for v_item in select * from jsonb_array_elements(p_new_matches)
    loop
      v_match_id := nullif(trim(coalesce(v_item->>'match_id', '')), '');
      if v_match_id is not null and exists (
        select 1
        from public.matches m
        where m.user_id = p_user_id
          and m.account_id = p_account_id
          and m.match_id = v_match_id
      ) then
        continue;
      end if;

      v_row_id := coalesce(nullif(trim(coalesce(v_item->>'id', '')), ''), 'henrik_' || v_match_id);
      if coalesce(v_row_id, '') = '' then
        continue;
      end if;

      insert into public.matches (
        user_id, account_id, id, match_id, date_key, time_str,
        kp, result, map, agent, score, kda, tags, season, note, source, detail_not_found
      )
      values (
        p_user_id,
        p_account_id,
        v_row_id,
        v_match_id,
        coalesce(v_item->>'date_key', ''),
        coalesce(v_item->>'time_str', ''),
        coalesce((v_item->>'kp')::int, 0),
        case when (v_item->>'result') in ('win', 'loss', 'draw') then v_item->>'result' else 'win' end,
        coalesce(v_item->>'map', ''),
        coalesce(v_item->>'agent', ''),
        coalesce(v_item->>'score', ''),
        coalesce(v_item->>'kda', ''),
        '{}',
        coalesce(v_item->>'season', ''),
        coalesce(v_item->>'note', ''),
        coalesce(nullif(v_item->>'source', ''), 'api'),
        coalesce((v_item->>'detail_not_found')::boolean, false)
      )
      on conflict (user_id, account_id, id) do nothing;

      get diagnostics v_rc = row_count;
      v_inserted := v_inserted + v_rc;
    end loop;
  end if;

  update public.valorant_accounts
  set
    settings = coalesce(settings, '{}'::jsonb) || coalesce(p_settings_patch, '{}'::jsonb),
    riot_puuid = coalesce(nullif(trim(coalesce(p_riot_puuid, '')), ''), riot_puuid),
    last_bg_sync_at = now(),
    last_bg_sync_status = left(coalesce(p_status, 'ok'), 48),
    last_bg_sync_error = left(coalesce(p_error, ''), 400),
    last_bg_match_id = coalesce(nullif(trim(coalesce(p_latest_match_id, '')), ''), last_bg_match_id),
    last_discord_goal_date = coalesce(nullif(trim(coalesce(p_discord_goal_date, '')), ''), last_discord_goal_date),
    last_discord_stoploss_date = coalesce(nullif(trim(coalesce(p_discord_stoploss_date, '')), ''), last_discord_stoploss_date)
  where user_id = p_user_id
    and id = p_account_id;

  if p_snapshot_payload is not null and jsonb_typeof(p_snapshot_payload) = 'object' then
    update public.public_snapshots
    set
      current_rank_id = coalesce((p_snapshot_payload->>'current_rank_id')::int, current_rank_id),
      current_kp = coalesce((p_snapshot_payload->>'current_kp')::int, current_kp),
      target_rank_id = coalesce((p_snapshot_payload->>'target_rank_id')::int, target_rank_id),
      daily_goal = coalesce((p_snapshot_payload->>'daily_goal')::int, daily_goal),
      today_kp = coalesce((p_snapshot_payload->>'today_kp')::int, today_kp),
      today_goal_hit = coalesce((p_snapshot_payload->>'today_goal_hit')::boolean, today_goal_hit),
      week_kp = coalesce((p_snapshot_payload->>'week_kp')::int, week_kp),
      week_wins = coalesce((p_snapshot_payload->>'week_wins')::int, week_wins),
      week_losses = coalesce((p_snapshot_payload->>'week_losses')::int, week_losses),
      week_goal_days = coalesce((p_snapshot_payload->>'week_goal_days')::int, week_goal_days),
      month_kp = coalesce((p_snapshot_payload->>'month_kp')::int, month_kp),
      month_goal_days = coalesce((p_snapshot_payload->>'month_goal_days')::int, month_goal_days),
      month_played_days = coalesce((p_snapshot_payload->>'month_played_days')::int, month_played_days),
      current_streak = coalesce((p_snapshot_payload->>'current_streak')::int, current_streak),
      best_streak = coalesce((p_snapshot_payload->>'best_streak')::int, best_streak),
      total_goal_days = coalesce((p_snapshot_payload->>'total_goal_days')::int, total_goal_days),
      best_agent = coalesce(p_snapshot_payload->>'best_agent', best_agent),
      best_map = coalesce(p_snapshot_payload->>'best_map', best_map),
      recent_days = coalesce(p_snapshot_payload->'recent_days', recent_days),
      badges = coalesce(p_snapshot_payload->'badges', badges)
    where user_id = p_user_id
      and is_verified = true;
  end if;

  return jsonb_build_object('inserted_count', v_inserted);
end;
$$;

revoke all on function public.bg_claim_schedule_execution(text, text, text, timestamptz) from public;
grant execute on function public.bg_claim_schedule_execution(text, text, text, timestamptz) to anon, authenticated;

revoke all on function public.bg_finish_schedule_execution(text, text, integer, integer, integer, text, text) from public;
grant execute on function public.bg_finish_schedule_execution(text, text, integer, integer, integer, text, text) to anon, authenticated;

revoke all on function public.bg_list_due_accounts(text, integer) from public;
grant execute on function public.bg_list_due_accounts(text, integer) to anon, authenticated;

revoke all on function public.bg_apply_account_sync(text, uuid, text, jsonb, jsonb, text, text, text, text, text, text, jsonb) from public;
grant execute on function public.bg_apply_account_sync(text, uuid, text, jsonb, jsonb, text, text, text, text, text, text, jsonb) to anon, authenticated;
