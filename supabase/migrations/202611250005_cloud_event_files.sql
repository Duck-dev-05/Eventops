-- Share Event Files metadata and binaries with members of each event.
create table if not exists public.event_files (
  id text primary key,
  event_id text not null references public.events(id) on delete cascade,
  name text not null,
  file_type text not null default 'application/octet-stream',
  size bigint not null default 0,
  uploaded_at timestamptz not null default now(),
  uploader text not null default '',
  folder text not null default ''
);

create table if not exists public.event_file_folders (
  id text primary key,
  event_id text not null references public.events(id) on delete cascade,
  name text not null
);

create index if not exists event_files_event_folder_idx on public.event_files(event_id, folder);
create index if not exists event_file_folders_event_idx on public.event_file_folders(event_id);

alter table public.event_files enable row level security;
alter table public.event_file_folders enable row level security;

drop policy if exists event_files_member_read on public.event_files;
drop policy if exists event_files_editor_write on public.event_files;
drop policy if exists event_file_folders_member_read on public.event_file_folders;
drop policy if exists event_file_folders_editor_write on public.event_file_folders;

create policy event_files_member_read on public.event_files
  for select to authenticated using (public.is_event_member(event_id));
create policy event_files_editor_write on public.event_files
  for all to authenticated using (public.is_event_editor(event_id))
  with check (public.is_event_editor(event_id));
create policy event_file_folders_member_read on public.event_file_folders
  for select to authenticated using (public.is_event_member(event_id));
create policy event_file_folders_editor_write on public.event_file_folders
  for all to authenticated using (public.is_event_editor(event_id))
  with check (public.is_event_editor(event_id));

grant select, insert, update, delete on public.event_files, public.event_file_folders to authenticated;

-- Enable file/folder change notifications when Realtime is available.
do $$
declare table_name text;
begin
  foreach table_name in array array['event_files','event_file_folders'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = table_name
    ) then
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    end if;
  end loop;
end;
$$;

-- Event-scoped Storage paths are events/<event_id>/<file_id>.
drop policy if exists eventops_media_read_own on storage.objects;
drop policy if exists eventops_media_insert_own on storage.objects;
drop policy if exists eventops_media_update_own on storage.objects;
drop policy if exists eventops_media_delete_own on storage.objects;

create policy eventops_media_read_own on storage.objects
  for select to authenticated
  using (bucket_id = 'eventops-media' and (
    (storage.foldername(name))[1] = (select auth.uid())::text or
    ((storage.foldername(name))[1] = 'events' and public.is_event_member((storage.foldername(name))[2]))
  ));
create policy eventops_media_insert_own on storage.objects
  for insert to authenticated
  with check (bucket_id = 'eventops-media' and (
    (storage.foldername(name))[1] = (select auth.uid())::text or
    ((storage.foldername(name))[1] = 'events' and public.is_event_editor((storage.foldername(name))[2]))
  ));
create policy eventops_media_update_own on storage.objects
  for update to authenticated
  using (bucket_id = 'eventops-media' and (
    (storage.foldername(name))[1] = (select auth.uid())::text or
    ((storage.foldername(name))[1] = 'events' and public.is_event_editor((storage.foldername(name))[2]))
  ))
  with check (bucket_id = 'eventops-media' and (
    (storage.foldername(name))[1] = (select auth.uid())::text or
    ((storage.foldername(name))[1] = 'events' and public.is_event_editor((storage.foldername(name))[2]))
  ));
create policy eventops_media_delete_own on storage.objects
  for delete to authenticated
  using (bucket_id = 'eventops-media' and (
    (storage.foldername(name))[1] = (select auth.uid())::text or
    ((storage.foldername(name))[1] = 'events' and public.is_event_editor((storage.foldername(name))[2]))
  ));
