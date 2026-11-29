-- Preserve relative paths when folders are imported into the Media Center.
alter table public.media_assets
  add column if not exists folder_path text not null default '';
