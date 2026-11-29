-- Private cloud storage for Media Center binaries, keyed by authenticated user and asset id.
insert into storage.buckets (id, name, public, file_size_limit)
values ('eventops-media', 'eventops-media', false, 104857600)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists eventops_media_read_own on storage.objects;
drop policy if exists eventops_media_insert_own on storage.objects;
drop policy if exists eventops_media_update_own on storage.objects;
drop policy if exists eventops_media_delete_own on storage.objects;

create policy eventops_media_read_own on storage.objects
  for select to authenticated
  using (bucket_id = 'eventops-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy eventops_media_insert_own on storage.objects
  for insert to authenticated
  with check (bucket_id = 'eventops-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy eventops_media_update_own on storage.objects
  for update to authenticated
  using (bucket_id = 'eventops-media' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'eventops-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy eventops_media_delete_own on storage.objects
  for delete to authenticated
  using (bucket_id = 'eventops-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
