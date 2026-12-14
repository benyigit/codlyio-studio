create table private.workspace_event_cursors (
  workspace_id text primary key references public.workspaces(id) on delete cascade,
  last_sequence bigint not null check (last_sequence > 0)
);

create table public.workspace_events (
  workspace_id text not null references public.workspaces(id) on delete cascade,
  sequence bigint not null check (sequence > 0),
  event_type text not null check (event_type in ('snapshot.updated', 'run.updated')),
  entity_id text not null,
  entity_revision bigint not null check (entity_revision > 0),
  created_at timestamptz not null default clock_timestamp(),
  primary key (workspace_id, sequence)
);

alter table public.workspace_events enable row level security;
revoke all on table public.workspace_events from public, anon, authenticated;
grant select on public.workspace_events to authenticated;
create policy workspace_events_read_member on public.workspace_events for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));

create function private.record_workspace_revision()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  event_name text;
  subject_id text;
  next_sequence bigint;
begin
  if tg_op = 'UPDATE' and new.revision <= old.revision then return new; end if;
  if tg_table_name = 'workspace_snapshots' then
    event_name := 'snapshot.updated';
    subject_id := new.workspace_id;
  else
    event_name := 'run.updated';
    subject_id := new.run_id;
  end if;

  -- Lock the tenant counter for the transaction so a later cursor cannot
  -- become visible before an earlier event in the same workspace.
  insert into private.workspace_event_cursors as cursors (workspace_id, last_sequence)
  values (new.workspace_id, 1)
  on conflict (workspace_id) do update set last_sequence = cursors.last_sequence + 1
  returning last_sequence into next_sequence;

  insert into public.workspace_events (workspace_id, sequence, event_type, entity_id, entity_revision)
  values (new.workspace_id, next_sequence, event_name, subject_id, new.revision);
  return new;
end;
$$;

revoke all on function private.record_workspace_revision() from public, anon, authenticated;
create trigger workspace_snapshot_revision_event
  after insert or update on public.workspace_snapshots
  for each row execute function private.record_workspace_revision();
create trigger workspace_run_revision_event
  after insert or update on public.workspace_runs
  for each row execute function private.record_workspace_revision();

create function public.workspace_events_since(target_workspace_id text, after_sequence bigint default 0, page_size integer default 100)
returns table(sequence text, event_type text, entity_id text, entity_revision text, created_at timestamptz)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if after_sequence is null or after_sequence < 0 or page_size is null or page_size not between 1 and 200 then
    raise exception 'Invalid event cursor or page size' using errcode = '22023';
  end if;
  return query
    select e.sequence::text, e.event_type, e.entity_id, e.entity_revision::text, e.created_at
    from public.workspace_events e
    where e.workspace_id = target_workspace_id and e.sequence > after_sequence
    order by e.sequence
    limit page_size;
end;
$$;
revoke all on function public.workspace_events_since(text, bigint, integer) from public, anon, authenticated;
grant execute on function public.workspace_events_since(text, bigint, integer) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.workspace_events;
  end if;
end;
$$;
