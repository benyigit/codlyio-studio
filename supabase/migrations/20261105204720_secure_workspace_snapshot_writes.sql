-- Route tenant document writes through one role-aware, revision-checked RPC.
-- Ordinary members can update operational state, but not employee/provider
-- configuration or workspace settings. Credentials never belong in snapshots.

create or replace function private.json_has_snapshot_secret(input_value jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  item record;
begin
  if jsonb_typeof(input_value) = 'object' then
    for item in select key, value from jsonb_each(input_value) loop
      if lower(item.key) ~ '(api.?key|client.?secret|access.?token|refresh.?token|password|authorization|credential)' then
        return true;
      end if;
      if private.json_has_snapshot_secret(item.value) then
        return true;
      end if;
    end loop;
  elsif jsonb_typeof(input_value) = 'array' then
    for item in select value from jsonb_array_elements(input_value) loop
      if private.json_has_snapshot_secret(item.value) then
        return true;
      end if;
    end loop;
  end if;
  return false;
end;
$$;
revoke all on function private.json_has_snapshot_secret(jsonb) from public, anon, authenticated;

create or replace function public.save_workspace_snapshot(
  target_workspace_id text,
  expected_revision bigint,
  snapshot jsonb
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  member_role text;
  current_data jsonb;
  current_revision bigint;
  next_revision bigint;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if target_workspace_id is null or jsonb_typeof(snapshot) is distinct from 'object'
     or octet_length(snapshot::text) >= 1000000 then
    raise exception 'Invalid workspace snapshot' using errcode = '22023';
  end if;
  if private.json_has_snapshot_secret(snapshot) then
    raise exception 'Credentials cannot be stored in workspace snapshots' using errcode = '22023';
  end if;

  select m.role into member_role
  from public.workspace_members m
  where m.workspace_id = target_workspace_id and m.user_id = actor_id;
  if member_role is null then
    raise exception 'Workspace membership required' using errcode = '42501';
  end if;

  select s.data, s.revision into current_data, current_revision
  from public.workspace_snapshots s
  where s.workspace_id = target_workspace_id
  for update;

  if not found then
    if expected_revision is not null then
      raise exception 'Workspace changed; reload before saving' using errcode = '40001';
    end if;
    if member_role <> 'owner' then
      raise exception 'Only the workspace owner can initialize its snapshot' using errcode = '42501';
    end if;
    insert into public.workspace_snapshots(workspace_id, data, revision)
    values(target_workspace_id, snapshot, 1);
    return 1;
  end if;

  if expected_revision is null or current_revision <> expected_revision then
    raise exception 'Workspace changed; reload before saving' using errcode = '40001';
  end if;

  if member_role = 'member' and (
    snapshot -> 'employees' is distinct from current_data -> 'employees'
    or snapshot -> 'settings' is distinct from current_data -> 'settings'
    or snapshot -> 'workspaceProfile' is distinct from current_data -> 'workspaceProfile'
  ) then
    raise exception 'Only workspace managers can change workspace configuration' using errcode = '42501';
  end if;

  next_revision := current_revision + 1;
  update public.workspace_snapshots
  set data = snapshot, revision = next_revision, updated_at = now()
  where workspace_id = target_workspace_id;
  return next_revision;
end;
$$;

revoke all on function public.save_workspace_snapshot(text, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.save_workspace_snapshot(text, bigint, jsonb) to authenticated;

revoke insert, update on public.workspace_snapshots from public, anon, authenticated;
grant select on public.workspace_snapshots to authenticated;
