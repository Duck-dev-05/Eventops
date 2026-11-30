-- EventOps complete cloud database setup. Run this entire file in Supabase SQL Editor.
-- Safe to rerun: tables, indexes, functions, triggers and publication membership are idempotent.
-- The desktop app uses only the public publishable key; Row Level Security protects every row.
--
-- PAGE -> DATABASE MAP
-- Event Workspace / Overview, Tasks, Team, Schedule, Activity:
--   events, tasks, team_members, team_departments, team_roles, event_crew,
--   event_crew_roles, event_schedule, activity, event_members (access control).
-- Show Control: cues. Media Center: media_assets plus private Storage binaries.
-- Event Files: event_file_folders and event_files plus private Storage binaries.
-- Team invitations: team_invitations and identity-bound Auth confirmation.
-- Live Operations: zones. Incident Management: incidents.
-- Display Manager inventory: displays. Authentication: Supabase-managed auth.users.
--
-- Team invitations are stored here; email delivery is handled separately by the protected invite-team-member Edge Function.
-- NOT STORED IN THESE TABLES
-- Theme choice is stored locally by the app; offline sync is not implemented.
-- Screen tests and Windows display detection are device-local operations.

create table if not exists public.events (
  id text primary key,
  name text not null,
  date text not null default '',
  time text not null default '',
  venue text not null default '',
  city text not null default '',
  status text not null default 'draft' check (status in ('live','upcoming','draft','completed')),
  attendees integer not null default 0,
  capacity integer not null default 0,
  owner text not null default '',
  owner_id uuid references auth.users(id) on delete cascade default auth.uid(),
  tasks_done integer not null default 0,
  tasks_total integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.events add column if not exists owner_id uuid references auth.users(id) on delete cascade default auth.uid();
alter table public.events add column if not exists created_at timestamptz not null default now();

create table if not exists public.event_members (
  event_id text not null references public.events(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','member','viewer')),
  invited_email text not null default '',
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

create or replace function public.add_event_owner_membership()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.owner_id is not null then
    insert into public.event_members(event_id, user_id, role, invited_email)
    values (new.id, new.owner_id, 'owner', '')
    on conflict (event_id, user_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists event_owner_membership on public.events;
create trigger event_owner_membership after insert on public.events
for each row execute function public.add_event_owner_membership();

create table if not exists public.team_members (
  id text primary key,
  name text not null,
  role text not null default '',
  events_count integer not null default 0,
  presence text not null default 'offline' check (presence in ('online','away','offline')),
  email text not null default '',
  phone text not null default '',
  created_by uuid references auth.users(id) on delete set null default auth.uid()
);
alter table public.team_members add column if not exists created_by uuid references auth.users(id) on delete set null default auth.uid();

create table if not exists public.team_departments (
  id text primary key,
  event_id text not null references public.events(id) on delete cascade,
  name text not null,
  description text not null default '',
  coordinator_id text references public.team_members(id) on delete set null,
  position integer not null default 0
);
create table if not exists public.team_roles (
  id text primary key,
  event_id text not null references public.events(id) on delete cascade,
  name text not null,
  responsibilities text not null default ''
);
create table if not exists public.event_crew (
  event_id text not null references public.events(id) on delete cascade,
  member_id text not null references public.team_members(id) on delete cascade,
  department_id text references public.team_departments(id) on delete set null,
  status text not null default 'invited' check (status in ('confirmed','invited','unavailable')),
  shift_start text not null default '',
  shift_end text not null default '',
  primary key(event_id, member_id)
);
create table if not exists public.event_crew_roles (
  event_id text not null,
  member_id text not null,
  role_id text not null references public.team_roles(id) on delete cascade,
  primary key(event_id, member_id, role_id),
  foreign key(event_id, member_id) references public.event_crew(event_id, member_id) on delete cascade
);
create table if not exists public.tasks (
  id text primary key,
  title text not null,
  description text not null default '',
  event_id text not null references public.events(id) on delete cascade,
  due text not null default '',
  priority text not null default 'medium' check (priority in ('high','medium','low')),
  assignee text not null default '',
  done boolean not null default false,
  member_id text references public.team_members(id) on delete set null,
  department_id text references public.team_departments(id) on delete set null,
  progress text not null default 'todo' check (progress in ('todo','in_progress','done')),
  blocked boolean not null default false
);
create table if not exists public.event_schedule (
  id text primary key,
  event_id text not null references public.events(id) on delete cascade,
  name text not null,
  start_time text not null,
  duration integer not null default 0,
  member_id text references public.team_members(id) on delete set null,
  department_id text references public.team_departments(id) on delete set null,
  status text not null default 'todo' check (status in ('todo','in_progress','ready','blocked')),
  notes text not null default '',
  position integer not null default 0
);
create table if not exists public.activity (
  id text primary key,
  event_id text references public.events(id) on delete cascade,
  actor text not null,
  action text not null,
  target text not null default '',
  time_label text not null,
  created_at timestamptz not null default now()
);

-- These existing app tables are retained in the cloud snapshot. They are user-owned until event scoping is added.
create table if not exists public.cues (id text primary key, position integer not null default 0, cue text not null, segment text not null default '', duration text not null default '', status text not null default 'queued' check (status in ('done','next','queued')), owner text not null default '', media_asset_id text, owner_id uuid references auth.users(id) on delete cascade default auth.uid());
alter table public.cues add column if not exists media_asset_id text;
create table if not exists public.media_assets (id text primary key, name text not null, kind text not null default 'document', size text not null default '', event_name text not null default '', folder_path text not null default '', uploader text not null default '', updated_label text not null default '', status text not null default 'ready', owner_id uuid references auth.users(id) on delete cascade default auth.uid());
alter table public.media_assets add column if not exists folder_path text not null default '';
create table if not exists public.zones (id text primary key, zone text not null, checked_in integer not null default 0, capacity integer not null default 0, status text not null default 'open' check (status in ('open','queued','closed')), owner_id uuid references auth.users(id) on delete cascade default auth.uid());
create table if not exists public.incidents (id text primary key, title text not null, severity text not null default 'low', status text not null default 'open', event_name text not null default '', reported_by text not null default '', time_label text not null default '', owner_id uuid references auth.users(id) on delete cascade default auth.uid(), event_id text references public.events(id) on delete set null, description text not null default '', assigned_to text references public.team_members(id) on delete set null, resolution text not null default '', reported_at timestamptz default now(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(), resolved_at timestamptz, history jsonb not null default '[]'::jsonb);
create table if not exists public.displays (id text primary key, order_no integer not null default 0, name text not null, short_name text not null default '', device_key text not null default '', connection text not null default 'disconnected', is_primary boolean not null default false, resolution text not null default '', refresh integer not null default 60, orientation text not null default 'landscape', scale integer not null default 100, pos_x integer not null default 0, pos_y integer not null default 0, pos_w integer not null default 50, pos_h integer not null default 50, supported_resolutions jsonb not null default '[]', supported_refresh_rates jsonb not null default '[]', adjustable boolean not null default false, note text not null default '', owner_id uuid references auth.users(id) on delete cascade default auth.uid());
create table if not exists public.event_files (id text primary key, event_id text not null references public.events(id) on delete cascade, name text not null, file_type text not null default 'application/octet-stream', size bigint not null default 0, uploaded_at timestamptz not null default now(), uploader text not null default '', folder text not null default '');
create table if not exists public.event_file_folders (id text primary key, event_id text not null references public.events(id) on delete cascade, name text not null);

alter table public.cues add column if not exists owner_id uuid references auth.users(id) on delete cascade default auth.uid();
alter table public.media_assets add column if not exists owner_id uuid references auth.users(id) on delete cascade default auth.uid();
alter table public.zones add column if not exists owner_id uuid references auth.users(id) on delete cascade default auth.uid();
alter table public.incidents add column if not exists owner_id uuid references auth.users(id) on delete cascade default auth.uid();
alter table public.incidents add column if not exists event_id text references public.events(id) on delete set null;
alter table public.incidents add column if not exists description text not null default '';
alter table public.incidents add column if not exists assigned_to text references public.team_members(id) on delete set null;
alter table public.incidents add column if not exists resolution text not null default '';
alter table public.incidents add column if not exists reported_at timestamptz default now();
alter table public.incidents add column if not exists created_at timestamptz not null default now();
alter table public.incidents add column if not exists updated_at timestamptz not null default now();
alter table public.incidents add column if not exists resolved_at timestamptz;
alter table public.incidents add column if not exists history jsonb not null default '[]'::jsonb;
create index if not exists incidents_event_status_idx on public.incidents(event_id, status, created_at desc);
alter table public.displays add column if not exists owner_id uuid references auth.users(id) on delete cascade default auth.uid();

create index if not exists event_members_user_idx on public.event_members(user_id, event_id);
create index if not exists tasks_event_due_idx on public.tasks(event_id, due);
create index if not exists event_schedule_event_time_idx on public.event_schedule(event_id, start_time, position);
create index if not exists activity_event_created_idx on public.activity(event_id, created_at desc);
create index if not exists event_files_event_folder_idx on public.event_files(event_id, folder);
create index if not exists event_file_folders_event_idx on public.event_file_folders(event_id);

-- Private binary storage for Media Center assets, Event Files, and cloud backup ZIPs.
-- Cloud backups use <auth.uid()>/cloud-backups/<backup-id>/... paths in this bucket;
-- the owner-prefix Storage policies below protect their list/read/write/delete access.
-- Media Center metadata remains in public.media_assets; backup manifests are stored alongside private ZIP parts.
insert into storage.buckets (id, name, public, file_size_limit)
values ('eventops-media', 'eventops-media', false, 104857600)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

create or replace function public.is_event_member(target_event text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.event_members em where em.event_id = target_event and em.user_id = (select auth.uid()))
$$;

create or replace function public.is_event_admin(target_event text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.event_members em where em.event_id = target_event and em.user_id = (select auth.uid()) and em.role in ('owner','admin'))
$$;

create or replace function public.is_event_editor(target_event text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.event_members em where em.event_id = target_event and em.user_id = (select auth.uid()) and em.role in ('owner','admin','member'))
$$;

alter table public.events enable row level security;
alter table public.event_members enable row level security;
alter table public.tasks enable row level security;
alter table public.team_members enable row level security;
alter table public.team_departments enable row level security;
alter table public.team_roles enable row level security;
alter table public.event_crew enable row level security;
alter table public.event_crew_roles enable row level security;
alter table public.event_schedule enable row level security;
alter table public.activity enable row level security;
alter table public.cues enable row level security;
alter table public.media_assets enable row level security;
alter table public.zones enable row level security;
alter table public.incidents enable row level security;
alter table public.displays enable row level security;
alter table public.event_files enable row level security;
alter table public.event_file_folders enable row level security;

-- Drop named policies first so this migration can safely recover from a partial earlier run.
drop policy if exists events_member_access on public.events;
drop policy if exists events_owner_insert on public.events;
drop policy if exists events_owner_update on public.events;
drop policy if exists events_owner_delete on public.events;
drop policy if exists event_members_member_read on public.event_members;
drop policy if exists event_members_owner_manage on public.event_members;
drop policy if exists tasks_event_read on public.tasks;
drop policy if exists tasks_event_write on public.tasks;
drop policy if exists departments_event_read on public.team_departments;
drop policy if exists departments_event_write on public.team_departments;
drop policy if exists roles_event_read on public.team_roles;
drop policy if exists roles_event_write on public.team_roles;
drop policy if exists crew_event_read on public.event_crew;
drop policy if exists crew_event_write on public.event_crew;
drop policy if exists crew_roles_event_read on public.event_crew_roles;
drop policy if exists crew_roles_event_write on public.event_crew_roles;
drop policy if exists schedule_event_read on public.event_schedule;
drop policy if exists schedule_event_write on public.event_schedule;
drop policy if exists activity_event_read on public.activity;
drop policy if exists activity_event_insert on public.activity;
drop policy if exists team_members_scoped_read on public.team_members;
drop policy if exists team_members_insert_own on public.team_members;
drop policy if exists team_members_update_scoped on public.team_members;
drop policy if exists team_members_delete_own on public.team_members;
drop policy if exists cues_owner_access on public.cues;
drop policy if exists media_assets_owner_access on public.media_assets;
drop policy if exists zones_owner_access on public.zones;
drop policy if exists incidents_owner_access on public.incidents;
drop policy if exists incidents_event_read on public.incidents;
drop policy if exists incidents_event_write on public.incidents;
drop policy if exists incidents_legacy_owner_access on public.incidents;
drop policy if exists displays_owner_access on public.displays;
drop policy if exists event_files_member_read on public.event_files;
drop policy if exists event_files_editor_write on public.event_files;
drop policy if exists event_file_folders_member_read on public.event_file_folders;
drop policy if exists event_file_folders_editor_write on public.event_file_folders;
drop policy if exists eventops_media_read_own on storage.objects;
drop policy if exists eventops_media_insert_own on storage.objects;
drop policy if exists eventops_media_update_own on storage.objects;
drop policy if exists eventops_media_delete_own on storage.objects;

drop policy if exists events_member_access on public.events;
create policy events_member_access on public.events for select to authenticated using (public.is_event_member(id));
drop policy if exists events_owner_insert on public.events;
create policy events_owner_insert on public.events for insert to authenticated with check (owner_id = (select auth.uid()));
drop policy if exists events_owner_update on public.events;
create policy events_owner_update on public.events for update to authenticated using (exists(select 1 from public.event_members em where em.event_id=id and em.user_id=(select auth.uid()) and em.role in ('owner','admin'))) with check (exists(select 1 from public.event_members em where em.event_id=id and em.user_id=(select auth.uid()) and em.role in ('owner','admin')));
drop policy if exists events_owner_delete on public.events;
create policy events_owner_delete on public.events for delete to authenticated using (exists(select 1 from public.event_members em where em.event_id=id and em.user_id=(select auth.uid()) and em.role='owner'));

drop policy if exists event_members_member_read on public.event_members;
create policy event_members_member_read on public.event_members for select to authenticated using (public.is_event_member(event_id));
drop policy if exists event_members_owner_manage on public.event_members;
create policy event_members_owner_manage on public.event_members for all to authenticated using (public.is_event_admin(event_id)) with check (public.is_event_admin(event_id));

create policy tasks_event_read on public.tasks for select to authenticated using (public.is_event_member(event_id));
create policy tasks_event_write on public.tasks for all to authenticated using (public.is_event_editor(event_id)) with check (public.is_event_editor(event_id));
create policy departments_event_read on public.team_departments for select to authenticated using (public.is_event_member(event_id));
create policy departments_event_write on public.team_departments for all to authenticated using (public.is_event_editor(event_id)) with check (public.is_event_editor(event_id));
create policy roles_event_read on public.team_roles for select to authenticated using (public.is_event_member(event_id));
create policy roles_event_write on public.team_roles for all to authenticated using (public.is_event_editor(event_id)) with check (public.is_event_editor(event_id));
create policy crew_event_read on public.event_crew for select to authenticated using (public.is_event_member(event_id));
create policy crew_event_write on public.event_crew for all to authenticated using (public.is_event_editor(event_id)) with check (public.is_event_editor(event_id));
create policy crew_roles_event_read on public.event_crew_roles for select to authenticated using (public.is_event_member(event_id));
create policy crew_roles_event_write on public.event_crew_roles for all to authenticated using (public.is_event_editor(event_id)) with check (public.is_event_editor(event_id));
create policy schedule_event_read on public.event_schedule for select to authenticated using (public.is_event_member(event_id));
create policy schedule_event_write on public.event_schedule for all to authenticated using (public.is_event_editor(event_id)) with check (public.is_event_editor(event_id));
create policy activity_event_read on public.activity for select to authenticated using (event_id is not null and public.is_event_member(event_id));
create policy activity_event_insert on public.activity for insert to authenticated with check (event_id is not null and public.is_event_editor(event_id));
create policy event_files_member_read on public.event_files for select to authenticated using (public.is_event_member(event_id));
create policy event_files_editor_write on public.event_files for all to authenticated using (public.is_event_editor(event_id)) with check (public.is_event_editor(event_id));
create policy event_file_folders_member_read on public.event_file_folders for select to authenticated using (public.is_event_member(event_id));
create policy event_file_folders_editor_write on public.event_file_folders for all to authenticated using (public.is_event_editor(event_id)) with check (public.is_event_editor(event_id));

create policy team_members_scoped_read on public.team_members for select to authenticated using (created_by=(select auth.uid()) or exists(select 1 from public.event_crew ec where ec.member_id=team_members.id and public.is_event_member(ec.event_id)));
create policy team_members_insert_own on public.team_members for insert to authenticated with check (created_by=(select auth.uid()));
create policy team_members_update_scoped on public.team_members for update to authenticated using (created_by=(select auth.uid()) or exists(select 1 from public.event_crew ec where ec.member_id=team_members.id and public.is_event_member(ec.event_id))) with check (created_by=(select auth.uid()) or exists(select 1 from public.event_crew ec where ec.member_id=team_members.id and public.is_event_member(ec.event_id)));
create policy team_members_delete_own on public.team_members for delete to authenticated using (created_by=(select auth.uid()));

create policy cues_owner_access on public.cues for all to authenticated using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));
create policy media_assets_owner_access on public.media_assets for all to authenticated using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));

-- Atomically clear cue references and remove the media metadata row.
create or replace function public.delete_media_asset(target_id text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  deleted_count integer;
begin
  update public.cues set media_asset_id = null where media_asset_id = target_id;
  delete from public.media_assets where id = target_id;
  get diagnostics deleted_count = row_count;
  if deleted_count = 0 then
    raise exception 'Media asset not found or access denied';
  end if;
end;
$$;
revoke all on function public.delete_media_asset(text) from public, anon;
grant execute on function public.delete_media_asset(text) to authenticated;

-- Atomically advance one user's rundown. Row locks serialize simultaneous GO attempts.
create or replace function public.advance_cue(current_cue_id text, next_cue_id text default null)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_owner uuid;
  next_owner uuid;
  changed integer;
begin
  if next_cue_id is not null and next_cue_id = current_cue_id then
    raise exception 'The current and next cue must be different';
  end if;

  select owner_id into current_owner from public.cues where id = current_cue_id for update;
  if not found or current_owner is distinct from (select auth.uid()) then
    raise exception 'The standby cue changed or is not available to this user';
  end if;
  update public.cues set status = 'done' where id = current_cue_id and status = 'next';
  get diagnostics changed = row_count;
  if changed <> 1 then
    raise exception 'The standby cue changed. Refresh the rundown before advancing.';
  end if;

  if next_cue_id is not null then
    select owner_id into next_owner from public.cues where id = next_cue_id for update;
    if not found or next_owner is distinct from (select auth.uid()) then
      raise exception 'The next queued cue changed or is not available to this user';
    end if;
    update public.cues set status = 'next' where id = next_cue_id and status = 'queued';
    get diagnostics changed = row_count;
    if changed <> 1 then
      raise exception 'The next queued cue changed. Refresh the rundown before advancing.';
    end if;
  end if;
end;
$$;
revoke all on function public.advance_cue(text, text) from public, anon;
grant execute on function public.advance_cue(text, text) to authenticated;

-- Swap schedule ordering fields atomically, only within an event the caller may edit.
create or replace function public.swap_schedule_items(target_event_id text, first_id text, second_id text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  first_time text;
  first_position integer;
  second_time text;
  second_position integer;
  changed integer;
begin
  if first_id = second_id then
    raise exception 'Choose two different schedule items';
  end if;

  select start_time, position into first_time, first_position
  from public.event_schedule where id = first_id and event_id = target_event_id for update;
  if not found then raise exception 'The first schedule item no longer exists in this event'; end if;
  select start_time, position into second_time, second_position
  from public.event_schedule where id = second_id and event_id = target_event_id for update;
  if not found then raise exception 'The second schedule item no longer exists in this event'; end if;

  update public.event_schedule set start_time = second_time, position = second_position
  where id = first_id and event_id = target_event_id;
  get diagnostics changed = row_count;
  if changed <> 1 then raise exception 'The first schedule item could not be reordered'; end if;
  update public.event_schedule set start_time = first_time, position = first_position
  where id = second_id and event_id = target_event_id;
  get diagnostics changed = row_count;
  if changed <> 1 then raise exception 'The second schedule item could not be reordered'; end if;
end;
$$;
revoke all on function public.swap_schedule_items(text, text, text) from public, anon;
grant execute on function public.swap_schedule_items(text, text, text) to authenticated;

create policy zones_owner_access on public.zones for all to authenticated using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));
create policy incidents_event_read on public.incidents for select to authenticated using (event_id is not null and public.is_event_member(event_id));
create policy incidents_event_write on public.incidents for all to authenticated using (event_id is not null and public.is_event_editor(event_id)) with check (event_id is not null and public.is_event_editor(event_id));
create policy incidents_legacy_owner_access on public.incidents for all to authenticated using (event_id is null and owner_id=(select auth.uid())) with check (event_id is null and owner_id=(select auth.uid()));
create policy displays_owner_access on public.displays for all to authenticated using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));

-- Cloud backup objects use <auth.uid()>/cloud-backups/<backup-uuid>/... in this private bucket.
-- The authenticated owner's prefix grants that user list/read access to backup folders;
-- the corresponding insert/update/delete policies below allow only that same owner prefix.
-- ZIP data is split into <=40 MiB parts, below this bucket's 100 MiB object limit.
create policy eventops_media_read_own on storage.objects for select to authenticated using (bucket_id = 'eventops-media' and ((storage.foldername(name))[1] = (select auth.uid())::text or ((storage.foldername(name))[1] = 'events' and public.is_event_member((storage.foldername(name))[2]))));
create policy eventops_media_insert_own on storage.objects for insert to authenticated with check (bucket_id = 'eventops-media' and ((storage.foldername(name))[1] = (select auth.uid())::text or ((storage.foldername(name))[1] = 'events' and public.is_event_editor((storage.foldername(name))[2]))));
create policy eventops_media_update_own on storage.objects for update to authenticated using (bucket_id = 'eventops-media' and ((storage.foldername(name))[1] = (select auth.uid())::text or ((storage.foldername(name))[1] = 'events' and public.is_event_editor((storage.foldername(name))[2])))) with check (bucket_id = 'eventops-media' and ((storage.foldername(name))[1] = (select auth.uid())::text or ((storage.foldername(name))[1] = 'events' and public.is_event_editor((storage.foldername(name))[2]))));
create policy eventops_media_delete_own on storage.objects for delete to authenticated using (bucket_id = 'eventops-media' and ((storage.foldername(name))[1] = (select auth.uid())::text or ((storage.foldername(name))[1] = 'events' and public.is_event_editor((storage.foldername(name))[2]))));

-- Grant API access only to authenticated clients; RLS remains the data boundary.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.events, public.event_members, public.tasks, public.team_members, public.team_departments, public.team_roles, public.event_crew, public.event_crew_roles, public.event_schedule, public.activity, public.cues, public.media_assets, public.zones, public.incidents, public.displays, public.event_files, public.event_file_folders to authenticated;
revoke all on function public.is_event_member(text) from public, anon;
revoke all on function public.is_event_admin(text) from public, anon;
revoke all on function public.is_event_editor(text) from public, anon;
grant execute on function public.is_event_member(text) to authenticated;
grant execute on function public.is_event_admin(text) to authenticated;
grant execute on function public.is_event_editor(text) to authenticated;

-- Enable change notifications for shared workspace records (idempotent).
do $$
declare table_name text;
begin
  foreach table_name in array array['events','event_members','tasks','team_members','team_departments','team_roles','event_crew','event_crew_roles','event_schedule','activity','cues','media_assets','zones','incidents','displays','event_files','event_file_folders'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = table_name
    ) then
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    end if;
  end loop;
end;
$$;


-- Team invitation schema and identity-bound event access.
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

-- Grant an exact, already-confirmed Auth account access to an invitation without issuing a duplicate Auth invite.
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
    where lower(auth_user.email) = invitation_email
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
      and lower(member.email) = invitation_email;

  return 'accepted';
end;
$$;
revoke all on function public.accept_team_invitation_for_existing_user(uuid) from public, anon, authenticated;
grant execute on function public.accept_team_invitation_for_existing_user(uuid) to service_role;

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
