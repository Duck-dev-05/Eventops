-- Delete media metadata and unlink all cue references in one database transaction.
create or replace function public.delete_media_asset(target_id text)
returns void
language plpgsql
as $$
declare
  deleted_count integer;
begin
  update public.cues
  set media_asset_id = null
  where media_asset_id = target_id;

  delete from public.media_assets
  where id = target_id;

  get diagnostics deleted_count = row_count;
  if deleted_count = 0 then
    raise exception 'Media asset not found or access denied';
  end if;
end;
$$;

revoke all on function public.delete_media_asset(text) from public, anon;
grant execute on function public.delete_media_asset(text) to authenticated;
