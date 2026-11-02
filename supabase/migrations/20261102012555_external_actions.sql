-- Separate from editable workspace snapshots: approvals and execution receipts survive reloads.
create table public.external_actions (
 id uuid primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 workspace_id text not null,
 run_id text not null check(length(run_id) between 1 and 160),
 employee_id text not null check(employee_id ~ '^staff-[0-9]+$'),
 status text not null default 'preparing' check(status in ('preparing','proposed','running','done','failed','unknown','cancelled')),
 proposal jsonb not null check(octet_length(proposal::text)<180000),
 signature text not null,
 result jsonb,
 error text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index external_actions_history on public.external_actions(user_id,workspace_id,run_id,created_at);
create unique index external_actions_one_running on public.external_actions(user_id,workspace_id) where status='running';
create unique index external_actions_one_pending_step on public.external_actions(user_id,workspace_id,run_id) where status in ('preparing','proposed','running');
alter table public.external_actions enable row level security;
revoke all on public.external_actions from anon,authenticated;
grant select,insert,update on public.external_actions to authenticated;
create policy actions_select_own on public.external_actions for select to authenticated using ((select auth.uid())=user_id);
create policy actions_insert_own on public.external_actions for insert to authenticated with check (
 (select auth.uid())=user_id and status='preparing' and exists (
  select 1 from public.workspace_snapshots s where s.user_id=(select auth.uid()) and (
   exists(select 1 from jsonb_array_elements(coalesce(s.data->'workspaces','[]'::jsonb)) w where w->>'id'=workspace_id)
   or (workspace_id='workspace-default' and jsonb_array_length(coalesce(s.data->'workspaces','[]'::jsonb))=0)
  )
 )
);
create policy actions_update_own on public.external_actions for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create function public.guard_external_action() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if TG_OP='INSERT' then
  -- Serialize per-user inserts so the preparation limit cannot race.
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text,0));
  if (select count(*) from public.external_actions where user_id=new.user_id and created_at>now()-interval '1 minute')>=10 then
   raise exception 'Action rate limit reached';
  end if;
  new.created_at:=now(); new.updated_at:=now(); new.status:='preparing'; new.result:=null; new.error:=null;
  return new;
 end if;
 if new.id<>old.id or new.user_id<>old.user_id or new.workspace_id<>old.workspace_id or new.run_id<>old.run_id or new.employee_id<>old.employee_id or (old.status<>'preparing' and (new.proposal<>old.proposal or new.signature<>old.signature)) or new.created_at<>old.created_at then
  raise exception 'Action proposals are immutable';
 end if;
 if not ((old.status='preparing' and new.status in ('proposed','done','failed','cancelled')) or (old.status='proposed' and new.status in ('running','cancelled')) or (old.status='running' and new.status in ('done','failed','unknown'))) then
  raise exception 'Invalid action transition';
 end if;
 new.updated_at:=now();
 return new;
end;
$$;
revoke all on function public.guard_external_action() from public;
create trigger guard_external_action before insert or update on public.external_actions for each row execute function public.guard_external_action();
