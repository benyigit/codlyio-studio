-- Workspace managers can review membership and remove only roles beneath their authority.
create or replace function public.create_workspace_invite(
  target_workspace_id text, invite_email text, invite_role text, supplied_token_hash text
) returns table(invite_id uuid, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); invite_id_value uuid; expiry timestamptz; normalized_email text;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if not private.can_manage_workspace(target_workspace_id) then raise exception 'Workspace manager access required'; end if;
  if invite_role is null or invite_role not in ('admin','member') then raise exception 'Invalid invite role'; end if;
  if invite_role='admin' and not exists(select 1 from public.workspace_members m where m.workspace_id=target_workspace_id and m.user_id=actor and m.role='owner') then
    raise exception 'Only the owner can invite an admin';
  end if;
  if invite_email is null or invite_email !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'A valid email is required'; end if;
  if supplied_token_hash is null or supplied_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid invite token'; end if;
  normalized_email:=lower(trim(invite_email));
  if exists(select 1 from public.workspace_members m join auth.users u on u.id=m.user_id where m.workspace_id=target_workspace_id and lower(u.email)=normalized_email) then
    raise exception 'This person is already a workspace member';
  end if;
  update public.workspace_invites i set revoked_at=now()
    where i.workspace_id=target_workspace_id and i.email=normalized_email and i.accepted_at is null and i.revoked_at is null and i.expires_at<=now();
  insert into public.workspace_invites(workspace_id,email,role,token_hash,invited_by)
    values(target_workspace_id,normalized_email,invite_role,supplied_token_hash,actor)
    returning id, public.workspace_invites.expires_at into invite_id_value,expiry;
  return query select invite_id_value,expiry;
end;
$$;

create function public.list_workspace_members(target_workspace_id text)
returns table(user_id uuid,email text,member_role text,joined_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not private.can_manage_workspace(target_workspace_id) then raise exception 'Workspace manager access required'; end if;
  return query select m.user_id,u.email,m.role,m.joined_at
    from public.workspace_members m join auth.users u on u.id=m.user_id
    where m.workspace_id=target_workspace_id order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end,m.joined_at;
end;
$$;

create function public.list_workspace_invites(target_workspace_id text)
returns table(invite_id uuid,email text,invite_role text,created_at timestamptz,expires_at timestamptz,invited_by uuid)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not private.can_manage_workspace(target_workspace_id) then raise exception 'Workspace manager access required'; end if;
  return query select i.id,i.email,i.role,i.created_at,i.expires_at,i.invited_by
    from public.workspace_invites i where i.workspace_id=target_workspace_id and i.accepted_at is null and i.revoked_at is null and i.expires_at>now()
    order by i.created_at desc limit 100;
end;
$$;

create function public.remove_workspace_member(target_workspace_id text,target_user_id uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare actor uuid:=auth.uid(); actor_role text; target_role text; affected integer;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if actor is null then raise exception 'Authentication required'; end if;
  select m.role into actor_role from public.workspace_members m where m.workspace_id=target_workspace_id and m.user_id=actor;
  if actor_role not in ('owner','admin') then raise exception 'Workspace manager access required'; end if;
  select m.role into target_role from public.workspace_members m where m.workspace_id=target_workspace_id and m.user_id=target_user_id;
  if target_role is null then return false; end if;
  if target_role='owner' then raise exception 'The workspace owner cannot be removed'; end if;
  if actor_role='admin' and target_role<>'member' then raise exception 'Admins can only remove members'; end if;
  delete from public.workspace_members where workspace_id=target_workspace_id and user_id=target_user_id;
  get diagnostics affected=row_count;
  return affected=1;
end;
$$;

revoke all on function public.create_workspace_invite(text,text,text,text) from public,anon;
revoke all on function public.list_workspace_members(text) from public,anon;
revoke all on function public.list_workspace_invites(text) from public,anon;
revoke all on function public.remove_workspace_member(text,uuid) from public,anon;
grant execute on function public.create_workspace_invite(text,text,text,text) to authenticated;
grant execute on function public.list_workspace_members(text) to authenticated;
grant execute on function public.list_workspace_invites(text) to authenticated;
grant execute on function public.remove_workspace_member(text,uuid) to authenticated;
