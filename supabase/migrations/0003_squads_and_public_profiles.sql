-- KP // PROTOCOL: Opt-in Public Snapshots, 30-Day Challenge Badges, & Friends Squads Leaderboard

create table if not exists public.public_snapshots (
  user_id uuid primary key references auth.users(id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9_-]{2,29}$'),
  display_name text not null check (char_length(trim(display_name)) between 1 and 48),
  is_public boolean not null default false,
  current_rank_id integer not null default 19,
  current_kp integer not null default 0,
  target_rank_id integer not null default 21,
  daily_goal integer not null default 25,
  today_kp integer not null default 0,
  today_goal_hit boolean not null default false,
  week_kp integer not null default 0,
  week_wins integer not null default 0,
  week_losses integer not null default 0,
  week_goal_days integer not null default 0,
  month_kp integer not null default 0,
  month_goal_days integer not null default 0,
  month_played_days integer not null default 0,
  current_streak integer not null default 0,
  best_streak integer not null default 0,
  total_goal_days integer not null default 0,
  best_agent text not null default '',
  best_map text not null default '',
  recent_days jsonb not null default '[]'::jsonb,
  badges jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists idx_public_snapshots_public_slug
  on public.public_snapshots (slug)
  where is_public = true;

drop trigger if exists trg_public_snapshots_updated_at on public.public_snapshots;
create trigger trg_public_snapshots_updated_at
  before update on public.public_snapshots
  for each row execute function public.set_updated_at();

create table if not exists public.squads (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 40),
  invite_code text not null unique check (invite_code ~ '^[A-Z0-9]{6,10}$'),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists idx_squads_created_by
  on public.squads (created_by);

create table if not exists public.squad_members (
  squad_id uuid not null references public.squads(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (squad_id, user_id)
);

create index if not exists idx_squad_members_user_id
  on public.squad_members (user_id);

-- Security-definer membership helpers (avoids recursive RLS policies)
create or replace function public.is_squad_member(p_squad_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.squad_members sm
    where sm.squad_id = p_squad_id
      and sm.user_id = (select auth.uid())
  );
$$;

create or replace function public.shares_squad_with(p_other_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.squad_members a
    join public.squad_members b on a.squad_id = b.squad_id
    where a.user_id = (select auth.uid())
      and b.user_id = p_other_user_id
  );
$$;

-- Create a squad and enroll caller as owner
create or replace function public.create_squad(p_name text)
returns table (
  id uuid,
  name text,
  invite_code text,
  created_by uuid,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_clean text := trim(coalesce(p_name, ''));
  v_count integer;
  v_code text;
  v_squad public.squads%rowtype;
  v_attempt integer := 0;
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  if char_length(v_clean) < 2 or char_length(v_clean) > 40 then
    raise exception 'INVALID_SQUAD_NAME';
  end if;

  select count(*) into v_count
  from public.squad_members sm
  where sm.user_id = v_uid;

  if v_count >= 5 then
    raise exception 'SQUAD_LIMIT_REACHED';
  end if;

  loop
    v_attempt := v_attempt + 1;
    v_code := upper(substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 6));
    begin
      insert into public.squads (name, invite_code, created_by)
      values (v_clean, v_code, v_uid)
      returning * into v_squad;
      exit;
    exception when unique_violation then
      if v_attempt >= 8 then
        raise exception 'CODE_GENERATION_FAILED';
      end if;
    end;
  end loop;

  insert into public.squad_members (squad_id, user_id, role)
  values (v_squad.id, v_uid, 'owner')
  on conflict (squad_id, user_id) do nothing;

  return query
  select v_squad.id, v_squad.name, v_squad.invite_code, v_squad.created_by, v_squad.created_at;
end;
$$;

-- Join a squad via invite code (max 25 members per squad)
create or replace function public.join_squad_by_code(p_code text)
returns table (
  id uuid,
  name text,
  invite_code text,
  created_by uuid,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_code text := upper(trim(coalesce(p_code, '')));
  v_squad public.squads%rowtype;
  v_members integer;
  v_my_squads integer;
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  select * into v_squad
  from public.squads s
  where s.invite_code = v_code;

  if not found then
    raise exception 'INVALID_INVITE_CODE';
  end if;

  if not exists (
    select 1 from public.squad_members sm
    where sm.squad_id = v_squad.id and sm.user_id = v_uid
  ) then
    select count(*) into v_my_squads
    from public.squad_members sm
    where sm.user_id = v_uid;

    if v_my_squads >= 5 then
      raise exception 'SQUAD_LIMIT_REACHED';
    end if;

    select count(*) into v_members
    from public.squad_members sm
    where sm.squad_id = v_squad.id;

    if v_members >= 25 then
      raise exception 'SQUAD_FULL';
    end if;

    insert into public.squad_members (squad_id, user_id, role)
    values (v_squad.id, v_uid, 'member')
    on conflict (squad_id, user_id) do nothing;
  end if;

  return query
  select v_squad.id, v_squad.name, v_squad.invite_code, v_squad.created_by, v_squad.created_at;
end;
$$;

-- Leave a squad and clean up if empty
create or replace function public.leave_squad(p_squad_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_remaining integer;
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  delete from public.squad_members sm
  where sm.squad_id = p_squad_id
    and sm.user_id = v_uid;

  select count(*) into v_remaining
  from public.squad_members sm
  where sm.squad_id = p_squad_id;

  if v_remaining = 0 then
    delete from public.squads s where s.id = p_squad_id;
  end if;

  return true;
end;
$$;

-- Restrict helper & RPC execution grants
revoke all on function public.is_squad_member(uuid) from public, anon;
grant execute on function public.is_squad_member(uuid) to authenticated;

revoke all on function public.shares_squad_with(uuid) from public, anon;
grant execute on function public.shares_squad_with(uuid) to authenticated;

revoke all on function public.create_squad(text) from public, anon;
grant execute on function public.create_squad(text) to authenticated;

revoke all on function public.join_squad_by_code(text) from public, anon;
grant execute on function public.join_squad_by_code(text) to authenticated;

revoke all on function public.leave_squad(uuid) from public, anon;
grant execute on function public.leave_squad(uuid) to authenticated;

-- Strict Row Level Security (RLS)
alter table public.public_snapshots enable row level security;
alter table public.squads enable row level security;
alter table public.squad_members enable row level security;

revoke all on public.squads from anon;
revoke all on public.squad_members from anon;
grant select on public.squads to authenticated;
grant select on public.squad_members to authenticated;

create policy "squads_select_member"
  on public.squads for select to authenticated
  using (public.is_squad_member(id));

create policy "squad_members_select_member"
  on public.squad_members for select to authenticated
  using (public.is_squad_member(squad_id));

revoke all on public.public_snapshots from anon;
grant select on public.public_snapshots to anon;
grant select, insert, update, delete on public.public_snapshots to authenticated;

create policy "public_snapshots_select_anon"
  on public.public_snapshots for select to anon
  using (is_public = true);

create policy "public_snapshots_select_auth"
  on public.public_snapshots for select to authenticated
  using (
    is_public = true
    or (select auth.uid()) = user_id
    or public.shares_squad_with(user_id)
  );

create policy "public_snapshots_insert_own"
  on public.public_snapshots for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "public_snapshots_update_own"
  on public.public_snapshots for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "public_snapshots_delete_own"
  on public.public_snapshots for delete to authenticated
  using ((select auth.uid()) = user_id);
