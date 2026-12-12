-- KP // PROTOCOL SaaS Schema (Normalized Profiles, Valorant Accounts, Multi-Season Matches + Strict RLS)

create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  lang text not null default 'tr' check (lang in ('tr', 'en')),
  active_account_id text,
  shared_api_key text not null default '',
  rso_puuid text,
  rso_game_name text,
  rso_tag_line text,
  rso_connected_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.valorant_accounts (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  label text not null,
  is_demo_mode boolean not null default false,
  riot_puuid text,
  riot_name text not null default '',
  riot_tag text not null default '',
  region text not null default 'eu',
  rso_verified boolean not null default false,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.matches (
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id text not null,
  id text not null,
  match_id text,
  date_key text not null,
  time_str text not null default '',
  kp integer not null default 0,
  result text not null default 'win' check (result in ('win', 'loss', 'draw')),
  map text not null default '',
  agent text not null default '',
  score text not null default '',
  kda text not null default '',
  tags text[] not null default '{}',
  season text not null default '',
  note text not null default '',
  source text not null default 'manual',
  detail_not_found boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, account_id, id),
  foreign key (user_id, account_id)
    references public.valorant_accounts(user_id, id)
    on delete cascade
);

-- Indexes for RLS predicates and common queries
create index if not exists idx_valorant_accounts_user_id
  on public.valorant_accounts (user_id);

create index if not exists idx_valorant_accounts_riot_puuid
  on public.valorant_accounts (riot_puuid)
  where riot_puuid is not null;

create index if not exists idx_matches_user_account_date
  on public.matches (user_id, account_id, date_key desc);

create index if not exists idx_matches_user_account_season
  on public.matches (user_id, account_id, season);

create unique index if not exists idx_matches_unique_riot_match
  on public.matches (user_id, account_id, match_id)
  where match_id is not null;

-- Updated_at triggers
drop trigger if exists trg_user_profiles_updated_at on public.user_profiles;
create trigger trg_user_profiles_updated_at
  before update on public.user_profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_valorant_accounts_updated_at on public.valorant_accounts;
create trigger trg_valorant_accounts_updated_at
  before update on public.valorant_accounts
  for each row execute function public.set_updated_at();

drop trigger if exists trg_matches_updated_at on public.matches;
create trigger trg_matches_updated_at
  before update on public.matches
  for each row execute function public.set_updated_at();

-- Strict Row Level Security (RLS) on all public tables
alter table public.user_profiles enable row level security;
alter table public.valorant_accounts enable row level security;
alter table public.matches enable row level security;

-- Explicit least-privilege grants (authenticated only, never anon)
revoke all on public.user_profiles from anon;
revoke all on public.valorant_accounts from anon;
revoke all on public.matches from anon;

grant select, insert, update, delete on public.user_profiles to authenticated;
grant select, insert, update, delete on public.valorant_accounts to authenticated;
grant select, insert, update, delete on public.matches to authenticated;

-- user_profiles policies
create policy "user_profiles_select_own"
  on public.user_profiles for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "user_profiles_insert_own"
  on public.user_profiles for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "user_profiles_update_own"
  on public.user_profiles for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "user_profiles_delete_own"
  on public.user_profiles for delete to authenticated
  using ((select auth.uid()) = user_id);

-- valorant_accounts policies
create policy "valorant_accounts_select_own"
  on public.valorant_accounts for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "valorant_accounts_insert_own"
  on public.valorant_accounts for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "valorant_accounts_update_own"
  on public.valorant_accounts for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "valorant_accounts_delete_own"
  on public.valorant_accounts for delete to authenticated
  using ((select auth.uid()) = user_id);

-- matches policies
create policy "matches_select_own"
  on public.matches for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "matches_insert_own"
  on public.matches for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "matches_update_own"
  on public.matches for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "matches_delete_own"
  on public.matches for delete to authenticated
  using ((select auth.uid()) = user_id);
