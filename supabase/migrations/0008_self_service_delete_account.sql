-- Self-service permanent account deletion for the currently authenticated user.
-- Cascades cleanly across auth.identities, auth.sessions, user_profiles, valorant_accounts,
-- matches, public_snapshots, squads, squad_members, and riot_verification_challenges.
create or replace function public.delete_own_account()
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

  delete from auth.users
  where id = v_uid;

  return found;
end;
$$;

revoke all on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;
