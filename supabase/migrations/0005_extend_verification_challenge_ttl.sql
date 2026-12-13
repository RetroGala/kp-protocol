-- Extend Riot Player Card verification challenge TTL from 15 minutes to 24 hours
-- because Riot only flushes equipped Player Card changes after completing a match.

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
