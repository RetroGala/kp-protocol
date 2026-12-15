-- 0012_bg_sync_enrich_existing_matches.sql
-- Allows server-side 2-minute background sync to backfill missing agent, map,
-- score, KDA, and season metadata on recently logged matches instead of ignoring them forever.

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
  v_map text;
  v_agent text;
  v_score text;
  v_kda text;
  v_season text;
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
      v_map := coalesce(v_item->>'map', '');
      v_agent := coalesce(v_item->>'agent', '');
      v_score := coalesce(v_item->>'score', '');
      v_kda := coalesce(v_item->>'kda', '');
      v_season := coalesce(v_item->>'season', '');

      if v_match_id is not null and exists (
        select 1
        from public.matches m
        where m.user_id = p_user_id
          and m.account_id = p_account_id
          and m.match_id = v_match_id
      ) then
        -- Backfill missing match details on existing rows without overwriting valid fields
        if v_map <> '' or v_agent <> '' or v_score <> '' or v_kda <> '' or v_season <> '' then
          update public.matches m
          set
            map = case
              when coalesce(m.map, '') in ('', 'Bilinmiyor', 'Unknown') and nullif(v_map, '') is not null then v_map
              else m.map
            end,
            agent = case
              when coalesce(m.agent, '') in ('', 'Bilinmiyor', 'Unknown') and nullif(v_agent, '') is not null then v_agent
              else m.agent
            end,
            score = case
              when coalesce(m.score, '') = '' and nullif(v_score, '') is not null then v_score
              else m.score
            end,
            kda = case
              when coalesce(m.kda, '') = '' and nullif(v_kda, '') is not null then v_kda
              else m.kda
            end,
            season = case
              when coalesce(m.season, '') = '' and nullif(v_season, '') is not null then v_season
              else m.season
            end,
            detail_not_found = case
              when coalesce(nullif(v_agent, ''), nullif(m.agent, '')) is not null then false
              else m.detail_not_found
            end
          where m.user_id = p_user_id
            and m.account_id = p_account_id
            and m.match_id = v_match_id;
        end if;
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
        v_map,
        v_agent,
        v_score,
        v_kda,
        '{}',
        v_season,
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

revoke all on function public.bg_apply_account_sync(text, uuid, text, jsonb, jsonb, text, text, text, text, text, text, jsonb) from public;
grant execute on function public.bg_apply_account_sync(text, uuid, text, jsonb, jsonb, text, text, text, text, text, text, jsonb) to anon, authenticated;
