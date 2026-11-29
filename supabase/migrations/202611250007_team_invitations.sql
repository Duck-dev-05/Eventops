-- Event invitations are created only by the invite-team-member Edge Function.
-- A confirmed invited account receives member access to exactly the invited event.
create table if not exists public.team_invitations (
  id uuid primary key default gen_random_uuid(),
  event_id text not null references public.events(id) on delete cascade,
  email text not null check (email = lower(btrim(email))),
  invited_by uuid references auth.users(id) on delete set null,
  accepted_by uuid references auth.users(id) on delete set null,
  auth_invite_id uuid,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked', 'expired')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz
);

drop index if exists public.team_invitations_one_pending_email_idx;
create unique index team_invitations_one_pending_email_idx
  on public.team_invitations(event_id, email) where status = 'pending';
create index if not exists team_invitations_pending_email_idx
  on public.team_invitations(email, created_at desc) where status = 'pending';
create index if not exists team_invitations_auth_invite_idx
  on public.team_invitations(auth_invite_id) where status = 'pending';

create or replace function public.prepare_team_invitation(target_event text, target_email text, target_inviter uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  invitation_id uuid;
begin
  if target_email is null
    or target_email <> lower(btrim(target_email))
    or length(target_email) > 254
    or target_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Invalid invitation email';
  end if;
  if not exists (
    select 1 from public.event_members as membership
    where membership.event_id = target_event
      and membership.user_id = target_inviter
      and membership.role in ('owner', 'admin')
  ) then
    raise exception 'Event owner or admin membership required';
  end if;

  update public.team_invitations
    set status = 'expired'
    where event_id = target_event and email = target_email
      and status = 'pending' and expires_at <= now();

  insert into public.team_invitations(event_id, email, invited_by)
    values (target_event, target_email, target_inviter)
    returning id into invitation_id;
  return invitation_id;
end;
$$;
revoke all on function public.prepare_team_invitation(text, text, uuid) from public, anon, authenticated;
grant execute on function public.prepare_team_invitation(text, text, uuid) to service_role;

create or replace function public.remove_unbound_team_invitation(target_invitation uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.team_invitations
    where id = target_invitation and status = 'pending' and auth_invite_id is null;
$$;
revoke all on function public.remove_unbound_team_invitation(uuid) from public, anon, authenticated;
grant execute on function public.remove_unbound_team_invitation(uuid) to service_role;

alter table public.team_invitations enable row level security;
revoke all on public.team_invitations from anon, authenticated;
grant all on public.team_invitations to service_role;

create or replace function public.accept_team_invitation_for_confirmed_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  accepted_invitation record;
  invitation_id uuid;
begin
  if new.email_confirmed_at is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.email_confirmed_at is not null then
    return new;
  end if;

  begin
    invitation_id := nullif(new.raw_user_meta_data ->> 'eventops_invitation_id', '')::uuid;
  exception when invalid_text_representation then
    invitation_id := null;
  end;

  if invitation_id is not null then
    update public.team_invitations as invitation
      set auth_invite_id = new.id
      where invitation.id = invitation_id
        and invitation.status = 'pending'
        and invitation.expires_at > now()
        and invitation.email = lower(new.email)
        and (invitation.auth_invite_id is null or invitation.auth_invite_id = new.id);
  end if;

  for accepted_invitation in
    update public.team_invitations as invitation
    set status = 'accepted', accepted_by = new.id, accepted_at = now()
    where invitation.status = 'pending'
      and invitation.expires_at > now()
      and invitation.email = lower(new.email)
      and invitation.auth_invite_id = new.id
    returning invitation.event_id, invitation.email
  loop
    insert into public.event_members(event_id, user_id, role, invited_email)
    values (accepted_invitation.event_id, new.id, 'member', accepted_invitation.email)
    on conflict (event_id, user_id) do nothing;
    update public.event_crew as crew
      set status = 'confirmed'
      from public.team_members as member
      where crew.event_id = accepted_invitation.event_id
        and crew.member_id = member.id
        and lower(member.email) = accepted_invitation.email;
  end loop;

  return new;
end;
$$;

revoke all on function public.accept_team_invitation_for_confirmed_user() from public, anon, authenticated;

-- Bind the Auth invite identity after inviteUserByEmail returns. If the invite was accepted
-- immediately, grant its event access here; otherwise the auth.users trigger handles acceptance.
create or replace function public.bind_team_invitation_user(target_invitation uuid, target_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  invitation_email text;
  invitation_event text;
  invitation_status text;
  accepted_user uuid;
  auth_email text;
  confirmed_at timestamptz;
begin
  select invitation.email, invitation.event_id, invitation.status, invitation.accepted_by
    into invitation_email, invitation_event, invitation_status, accepted_user
    from public.team_invitations as invitation
    where invitation.id = target_invitation
      and (
        (invitation.status = 'pending' and invitation.expires_at > now())
        or (invitation.status = 'accepted' and invitation.accepted_by = target_user)
      )
    for update;
  if invitation_email is null then
    raise exception 'Pending team invitation not found or expired';
  end if;

  select lower(auth_user.email), auth_user.email_confirmed_at
    into auth_email, confirmed_at
    from auth.users as auth_user
    where auth_user.id = target_user;
  if auth_email is null or auth_email <> lower(invitation_email) then
    raise exception 'Auth invite user does not match the invitation email';
  end if;
  if invitation_status = 'accepted' and accepted_user = target_user then
    return;
  end if;

  update public.team_invitations
    set auth_invite_id = target_user
    where id = target_invitation and status = 'pending' and expires_at > now()
      and (auth_invite_id is null or auth_invite_id = target_user);
  if not found then
    raise exception 'Team invitation is no longer pending';
  end if;

  if confirmed_at is not null then
    update public.team_invitations
      set status = 'accepted', accepted_by = target_user, accepted_at = now()
      where id = target_invitation and status = 'pending' and expires_at > now();
    insert into public.event_members(event_id, user_id, role, invited_email)
      values (invitation_event, target_user, 'member', invitation_email)
      on conflict (event_id, user_id) do nothing;
    update public.event_crew as crew
      set status = 'confirmed'
      from public.team_members as member
      where crew.event_id = invitation_event
        and crew.member_id = member.id
        and lower(member.email) = lower(invitation_email);
  end if;
end;
$$;

revoke all on function public.bind_team_invitation_user(uuid, uuid) from public, anon, authenticated;
grant execute on function public.bind_team_invitation_user(uuid, uuid) to service_role;

-- Recover the exact Auth invite if the Edge Function stopped after Auth sent it.
create or replace function public.bind_pending_team_invitation(target_invitation uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  invitation_email text;
  target_user uuid;
begin
  select invitation.email
    into invitation_email
    from public.team_invitations as invitation
    where invitation.id = target_invitation
      and invitation.status = 'pending'
      and invitation.auth_invite_id is null
      and invitation.expires_at > now()
    for update;
  if invitation_email is null then
    return null;
  end if;

  select auth_user.id
    into target_user
    from auth.users as auth_user
    where auth_user.raw_user_meta_data ->> 'eventops_invitation_id' = target_invitation::text
      and lower(auth_user.email) = invitation_email
      and auth_user.invited_at is not null
    order by auth_user.invited_at desc
    limit 1;
  if target_user is null then
    return null;
  end if;

  update public.team_invitations
    set auth_invite_id = target_user
    where id = target_invitation and status = 'pending'
      and auth_invite_id is null and expires_at > now();
  if not found then
    return null;
  end if;
  return target_user;
end;
$$;
revoke all on function public.bind_pending_team_invitation(uuid) from public, anon, authenticated;
grant execute on function public.bind_pending_team_invitation(uuid) to service_role;

drop trigger if exists team_invitation_grant_event_access on auth.users;
create trigger team_invitation_grant_event_access
after insert or update on auth.users
for each row execute function public.accept_team_invitation_for_confirmed_user();
