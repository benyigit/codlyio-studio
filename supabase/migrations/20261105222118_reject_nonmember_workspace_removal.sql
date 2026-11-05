create or replace function public.remove_workspace_member(target_workspace_id text,target_user_id uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare actor uuid:=auth.uid(); actor_role text; target_role text; affected integer;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  select m.role into actor_role from public.workspace_members m where m.workspace_id=target_workspace_id and m.user_id=actor;
  if actor_role is null or actor_role not in ('owner','admin') then
    raise exception 'Workspace manager access required';
  end if;
  select m.role into target_role from public.workspace_members m where m.workspace_id=target_workspace_id and m.user_id=target_user_id;
  if target_role is null then return false; end if;
  if target_role='owner' then raise exception 'The workspace owner cannot be removed'; end if;
  if actor_role='admin' and target_role<>'member' then raise exception 'Admins can only remove members'; end if;
  delete from public.workspace_members where workspace_id=target_workspace_id and user_id=target_user_id;
  get diagnostics affected=row_count;
  return affected=1;
end;
$$;
