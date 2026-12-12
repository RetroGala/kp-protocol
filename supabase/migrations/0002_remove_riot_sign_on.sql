update public.valorant_accounts
set settings = settings - 'rsoVerified'
where settings ? 'rsoVerified';

alter table public.user_profiles
  drop column if exists rso_puuid,
  drop column if exists rso_game_name,
  drop column if exists rso_tag_line,
  drop column if exists rso_connected_at;

alter table public.valorant_accounts
  drop column if exists rso_verified;
