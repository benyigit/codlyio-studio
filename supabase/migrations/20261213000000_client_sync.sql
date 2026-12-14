alter table public.workspace_events drop constraint workspace_events_event_type_check;
alter table public.workspace_events add constraint workspace_events_event_type_check
  check (event_type in ('snapshot.updated','run.updated','approval.updated'));

-- Only invalidate the approvals list. Never broadcast proposals, arguments or receipts.
create function private.record_approval_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare n bigint;
begin
  if tg_op='UPDATE' and new.status is not distinct from old.status then return new; end if;
  insert into private.workspace_event_cursors as c(workspace_id,last_sequence)
    values(new.workspace_id,1) on conflict(workspace_id) do update
    set last_sequence=c.last_sequence+1 returning last_sequence into n;
  insert into public.workspace_events(workspace_id,sequence,event_type,entity_id,entity_revision)
    values(new.workspace_id,n,'approval.updated',new.id::text,n);
  return new;
end;
$$;
revoke all on function private.record_approval_change() from public,anon,authenticated;
create trigger workspace_approval_event after insert or update of status on public.external_actions
  for each row execute function private.record_approval_change();

-- One consistent read under the caller's RLS. A changed snapshot needs its newer
-- run overlays too, even when those events were on an earlier page.
create function public.workspace_event_state(target_workspace_id text, after_sequence bigint,
  through_sequence bigint, known_revision bigint) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('revision',s.revision,'snapshot',
    case when s.revision>known_revision then s.data end,
    'runs',coalesce((
      select jsonb_agg(jsonb_build_object('run_id',r.run_id,'state',r.state,'updated_at',r.updated_at)
                       order by r.updated_at desc)
      from public.workspace_runs r where r.workspace_id=s.workspace_id
      and (r.updated_at>s.updated_at or r.state->>'workflowId' is not null)
      and (s.revision>known_revision or exists (
        select 1 from public.workspace_events e where e.workspace_id=s.workspace_id
        and e.event_type='run.updated' and e.entity_id=r.run_id
        and e.sequence>after_sequence and e.sequence<=through_sequence))
    ),'[]'::jsonb),'updatedAt',s.updated_at)
  from public.workspace_snapshots s where s.workspace_id=target_workspace_id
  and after_sequence>=0 and through_sequence>after_sequence and through_sequence-after_sequence<=100
$$;
revoke all on function public.workspace_event_state(text,bigint,bigint,bigint) from public,anon,authenticated;
grant execute on function public.workspace_event_state(text,bigint,bigint,bigint) to authenticated;
