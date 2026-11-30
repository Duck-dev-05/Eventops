-- Add event access for an exact, already-confirmed account without sending a duplicate Auth invite.
-- Returns accepted, unconfirmed, or NULL when no matching Auth account exists (or the invite is no longer pending).
create or replace function public.accept_team_invitation_for_existing_user(target_invitation uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  invitation_email text;
  invitation_event text;
  target_user uuid;
  confirmed_at timestamptz;
begin
  select invitation.email, invitation.event_id
    into invitation_email, invitation_event
    from public.team_invitations as invitation
    where invitation.id = target_invitation
      and invitation.status = 'pending'
      and invitation.expires_at > now()
    for update;
  if invitation_email is null then
    return null;
  end if;

  select auth_user.id, auth_user.email_confirmed_at
    into target_user, confirmed_at
    from auth.users as auth_user
    where lower(auth_user.email) = lower(invitation_email)
    limit 1;
  if target_user is null then
    return null;
  end if;
  if confirmed_at is null then
    return 'unconfirmed';
  end if;

  update public.team_invitations
    set status = 'accepted', auth_invite_id = target_user, accepted_by = target_user, accepted_at = now()
    where id = target_invitation and status = 'pending' and expires_at > now();
  if not found then
    return null;
  end if;

  insert into public.event_members(event_id, user_id, role, invited_email)
    values (invitation_event, target_user, 'member', invitation_email)
    on conflict (event_id, user_id) do nothing;
  update public.event_crew as crew
    set status = 'confirmed'
    from public.team_members as member
    where crew.event_id = invitation_event
      and crew.member_id = member.id
      and lower(member.email) = lower(invitation_email);

  return 'accepted';
end;
$$;
revoke all on function public.accept_team_invitation_for_existing_user(uuid) from public, anon, authenticated;
grant execute on function public.accept_team_invitation_for_existing_user(uuid) to service_role;
