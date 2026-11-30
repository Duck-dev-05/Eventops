-- Incident response fields and event-scoped access.
-- Keeps pre-existing standalone incidents accessible only to their original owner.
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

drop policy if exists incidents_owner_access on public.incidents;
drop policy if exists incidents_event_read on public.incidents;
drop policy if exists incidents_event_write on public.incidents;
drop policy if exists incidents_legacy_owner_access on public.incidents;

create policy incidents_event_read on public.incidents for select to authenticated
using (event_id is not null and public.is_event_member(event_id));
create policy incidents_event_write on public.incidents for all to authenticated
using (event_id is not null and public.is_event_editor(event_id))
with check (event_id is not null and public.is_event_editor(event_id));
create policy incidents_legacy_owner_access on public.incidents for all to authenticated
using (event_id is null and owner_id = (select auth.uid()))
with check (event_id is null and owner_id = (select auth.uid()));
