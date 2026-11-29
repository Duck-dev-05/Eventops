-- Add transactional show-cue advancement and event schedule reordering.
-- Apply in Supabase SQL Editor after the existing EventOps cloud schema migrations.

-- Advance one user's rundown in a single transaction. Row locks serialize concurrent GO attempts.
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

-- Swap schedule ordering fields atomically; event RLS remains the authorization boundary.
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
