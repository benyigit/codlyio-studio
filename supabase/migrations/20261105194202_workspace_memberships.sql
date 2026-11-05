-- Normalize account-owned snapshots into workspace tenants and memberships.
-- Existing data is split per workspace; duplicate legacy IDs are namespaced
-- deterministically while composio_scope_id preserves the old owner connection.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

do $$
begin
  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'workspace_snapshots'
  ) then
    alter publication supabase_realtime drop table public.workspace_snapshots;
  end if;
end;
$$;
alter table public.workspace_snapshots set schema private;
alter table private.workspace_snapshots rename to account_workspace_snapshots_legacy;

create table public.workspaces (
  id text primary key check (id ~ '^workspace-[A-Za-z0-9_-]{1,120}$'),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  legacy_id text not null,
  composio_scope_id text not null,
  name text not null check (length(name) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(owner_user_id, legacy_id)
);

create table public.workspace_members (
  workspace_id text not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','admin','member')),
  joined_at timestamptz not null default now(),
  invited_by uuid references auth.users(id) on delete set null,
  primary key(workspace_id, user_id)
);
create index workspace_members_by_user on public.workspace_members(user_id, workspace_id);

create table public.workspace_invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspaces(id) on delete cascade,
  email text not null check (email = lower(trim(email)) and length(email) between 3 and 320),
  role text not null check (role in ('admin','member')),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  invited_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz
);
create unique index workspace_invites_one_pending_email
  on public.workspace_invites(workspace_id, email) where accepted_at is null and revoked_at is null;

create table public.workspace_snapshots (
  workspace_id text primary key references public.workspaces(id) on delete cascade,
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and octet_length(data::text) < 1000000),
  revision bigint not null default 1 check (revision >= 1),
  updated_at timestamptz not null default now()
);

-- Map each old per-user workspace into a tenant row without losing content.
create temporary table workspace_migration_map (
  owner_user_id uuid not null,
  legacy_id text not null,
  workspace_id text not null,
  name text not null,
  data jsonb not null,
  revision bigint not null,
  primary key(owner_user_id, legacy_id)
);

insert into workspace_migration_map(owner_user_id, legacy_id, workspace_id, name, data, revision)
with expanded as (
  select s.user_id as owner_user_id,
    coalesce(w.value->>'id', 'workspace-default') as legacy_id,
    coalesce(nullif(left(trim(w.value->>'name'),60),''), 'Codlyio Studio') as name,
    coalesce(w.value->'data', s.data - 'workspaces' - 'activeWorkspaceId') as data,
    s.revision
  from private.account_workspace_snapshots_legacy s
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(s.data->'workspaces') = 'array' and jsonb_array_length(s.data->'workspaces') > 0
      then s.data->'workspaces'
      else jsonb_build_array(jsonb_build_object(
        'id', coalesce(s.data->>'activeWorkspaceId','workspace-default'),
        'name', coalesce(nullif(left(trim(s.data->'workspaceProfile'->>'name'),60),''), nullif(left(trim(s.data->'settings'->>'workspaceName'),60),''), 'Codlyio Studio'),
        'data', s.data - 'workspaces' - 'activeWorkspaceId')) end
  ) as w(value)
), keyed as (
  select expanded.*, count(*) over(partition by legacy_id) as collision_count
  from expanded
)
select owner_user_id, legacy_id,
  case when collision_count = 1 and legacy_id ~ '^workspace-[A-Za-z0-9_-]{1,120}$'
    then legacy_id
    else 'workspace-' || substr(md5(owner_user_id::text || ':' || legacy_id), 1, 32) end,
  left(name,60), case when jsonb_typeof(data) = 'object' then data else '{}'::jsonb end, revision
from keyed;

insert into public.workspaces(id, owner_user_id, legacy_id, composio_scope_id, name)
select workspace_id, owner_user_id, legacy_id, legacy_id, name from workspace_migration_map;
insert into public.workspace_snapshots(workspace_id, data, revision)
select workspace_id, data, revision from workspace_migration_map;
insert into public.workspace_members(workspace_id, user_id, role)
select workspace_id, owner_user_id, 'owner' from workspace_migration_map;

-- Keep durable action history attached to the newly normalized tenant key.
update public.external_actions a
set workspace_id = m.workspace_id
from workspace_migration_map m
where a.user_id = m.owner_user_id and a.workspace_id = m.legacy_id;
drop table workspace_migration_map;

create function private.is_workspace_member(target_workspace_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = target_workspace_id and m.user_id = (select auth.uid())
  );
$$;

create function private.can_manage_workspace(target_workspace_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = target_workspace_id and m.user_id = (select auth.uid()) and m.role in ('owner','admin')
  );
$$;
grant usage on schema private to authenticated;
revoke all on function private.is_workspace_member(text) from public, anon;
revoke all on function private.can_manage_workspace(text) from public, anon;
grant execute on function private.is_workspace_member(text) to authenticated;
grant execute on function private.can_manage_workspace(text) to authenticated;

create function private.add_workspace_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.workspace_members(workspace_id, user_id, role) values(new.id, new.owner_user_id, 'owner');
  return new;
end;
$$;
revoke all on function private.add_workspace_owner() from public, anon, authenticated;
create trigger workspace_add_owner after insert on public.workspaces
for each row execute function private.add_workspace_owner();

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_invites enable row level security;
alter table public.workspace_snapshots enable row level security;
revoke all on public.workspaces, public.workspace_members, public.workspace_invites, public.workspace_snapshots from public, anon, authenticated;
grant select, insert, delete on public.workspaces to authenticated;
grant update(name, updated_at) on public.workspaces to authenticated;
grant select on public.workspace_members to authenticated;
grant select, insert, update on public.workspace_snapshots to authenticated;

create policy workspaces_read_member on public.workspaces for select to authenticated
  using ((select private.is_workspace_member(id)));
create policy workspaces_create_owner on public.workspaces for insert to authenticated
  with check (owner_user_id = (select auth.uid()));
create policy workspaces_update_manager on public.workspaces for update to authenticated
  using ((select private.can_manage_workspace(id)))
  with check (owner_user_id = (select auth.uid()) or (select private.is_workspace_member(id)));
create policy workspaces_delete_owner on public.workspaces for delete to authenticated
  using (owner_user_id = (select auth.uid()));

create policy workspace_members_read on public.workspace_members for select to authenticated
  using (user_id = (select auth.uid()) or (select private.can_manage_workspace(workspace_id)));
create policy workspace_snapshots_read on public.workspace_snapshots for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));
create policy workspace_snapshots_insert on public.workspace_snapshots for insert to authenticated
  with check ((select private.is_workspace_member(workspace_id)));
create policy workspace_snapshots_update on public.workspace_snapshots for update to authenticated
  using ((select private.is_workspace_member(workspace_id)))
  with check ((select private.is_workspace_member(workspace_id)));
create policy workspace_snapshots_delete on public.workspace_snapshots for delete to authenticated
  using ((select private.can_manage_workspace(workspace_id)));

create function public.create_workspace_invite(
  target_workspace_id text, invite_email text, invite_role text, supplied_token_hash text
) returns table(invite_id uuid, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); invite_id_value uuid; expiry timestamptz;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if not private.can_manage_workspace(target_workspace_id) then raise exception 'Workspace manager access required'; end if;
  if invite_role not in ('admin','member') then raise exception 'Invalid invite role'; end if;
  if invite_role = 'admin' and not exists(select 1 from public.workspace_members m where m.workspace_id=target_workspace_id and m.user_id=actor and m.role='owner') then
    raise exception 'Only the owner can invite an admin';
  end if;
  if invite_email is null or invite_email !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'A valid email is required'; end if;
  if supplied_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid invite token'; end if;
  insert into public.workspace_invites(workspace_id,email,role,token_hash,invited_by)
    values(target_workspace_id,lower(trim(invite_email)),invite_role,supplied_token_hash,actor)
    returning id, public.workspace_invites.expires_at into invite_id_value,expiry;
  return query select invite_id_value,expiry;
end;
$$;

create function public.accept_workspace_invite(supplied_token_hash text)
returns table(workspace_id text, workspace_name text, member_role text)
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); actor_email text; verified_at timestamptz; invite public.workspace_invites%rowtype;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  select lower(u.email),u.email_confirmed_at into actor_email,verified_at from auth.users u where u.id=actor;
  if actor_email is null or verified_at is null then raise exception 'Verify your email before accepting an invitation'; end if;
  select * into invite from public.workspace_invites i
  where i.token_hash=supplied_token_hash and i.email=actor_email and i.accepted_at is null and i.revoked_at is null and i.expires_at>now()
  for update;
  if not found then raise exception 'Invitation is invalid, expired, or belongs to another email'; end if;
  insert into public.workspace_members(workspace_id,user_id,role,invited_by)
  values(invite.workspace_id,actor,invite.role,invite.invited_by)
  on conflict on constraint workspace_members_pkey do nothing;
  update public.workspace_invites set accepted_at=now(),accepted_by=actor where id=invite.id;
  return query select w.id,w.name,invite.role from public.workspaces w where w.id=invite.workspace_id;
end;
$$;

create function public.revoke_workspace_invite(target_invite_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); affected integer;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  update public.workspace_invites i set revoked_at=now()
  where i.id=target_invite_id and i.accepted_at is null and i.revoked_at is null
    and private.can_manage_workspace(i.workspace_id)
    and (exists(select 1 from public.workspace_members m where m.workspace_id=i.workspace_id and m.user_id=actor and m.role='owner') or i.role='member');
  get diagnostics affected = row_count;
  return affected=1;
end;
$$;

revoke all on function public.create_workspace_invite(text,text,text,text) from public, anon;
revoke all on function public.accept_workspace_invite(text) from public, anon;
revoke all on function public.revoke_workspace_invite(uuid) from public, anon;
grant execute on function public.create_workspace_invite(text,text,text,text) to authenticated;
grant execute on function public.accept_workspace_invite(text) to authenticated;
grant execute on function public.revoke_workspace_invite(uuid) to authenticated;

-- Only RPCs can access invitation records; never expose token hashes to the client.
grant usage on schema public to authenticated;

drop policy if exists actions_select_own on public.external_actions;
drop policy if exists actions_insert_own on public.external_actions;
drop policy if exists actions_update_own on public.external_actions;
create policy actions_select_member on public.external_actions for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));
create policy actions_insert_member on public.external_actions for insert to authenticated
  with check (user_id=(select auth.uid()) and status='preparing' and (select private.is_workspace_member(workspace_id)));
create policy actions_update_member on public.external_actions for update to authenticated
  using ((select private.is_workspace_member(workspace_id)))
  with check ((select private.is_workspace_member(workspace_id)));
drop index if exists public.external_actions_one_running;
drop index if exists public.external_actions_one_pending_step;
create unique index external_actions_one_running on public.external_actions(workspace_id) where status='running';
create unique index external_actions_one_pending_step on public.external_actions(workspace_id,run_id) where status in ('preparing','proposed','running');

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.workspace_snapshots;
    exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.workspace_members;
    exception when duplicate_object then null; end;
  end if;
end;
$$;
