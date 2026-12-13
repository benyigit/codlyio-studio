create table private.office_decisions (
 workspace_id text not null references public.workspaces(id) on delete cascade,
 topic text not null, version integer not null, decision text not null,
 author uuid not null references auth.users(id), created_at timestamptz not null default now(),
 source_run text, source_message uuid,
 primary key(workspace_id,topic,version)
);
revoke all on private.office_decisions from public,anon,authenticated;

create function private.effective_office_decisions(wid text) returns jsonb
language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(d) order by topic),'[]') from (
  select distinct on (topic) topic,version,decision,author,created_at,source_run,source_message
  from private.office_decisions where workspace_id=wid order by topic, version desc
 ) d
$$;
revoke all on function private.effective_office_decisions(text) from public,anon,authenticated;

create function public.office_memory(wid text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.is_workspace_member(wid) then raise exception 'Access denied' using errcode='42501'; end if;
 return private.effective_office_decisions(wid);
end $$;
revoke all on function public.office_memory(text) from public,anon,authenticated;
grant execute on function public.office_memory(text) to authenticated;

create function public.save_office_decision(wid text, topic_key text, decision_text text,
 expected_version integer default null, source_run_id text default null, source_message_id uuid default null, confirmation text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare current_row private.office_decisions; related_rows jsonb; proof text;
begin
 if auth.uid() is null or not private.can_manage_workspace(wid) then raise exception 'Access denied' using errcode='42501'; end if;
 if topic_key is null or topic_key !~ '^[a-z0-9][a-z0-9-]{0,47}$'
    or coalesce(length(trim(decision_text)),0) not between 1 and 600 then raise exception 'Invalid decision'; end if;
 perform 1 from public.workspaces where id=wid for update;
 select * into current_row from private.office_decisions where workspace_id=wid and topic=topic_key order by version desc limit 1;
 if current_row.version is null and (select count(distinct topic) from private.office_decisions where workspace_id=wid)>=24 then
  raise exception 'Office memory topic limit reached';
 end if;
 if current_row.decision=trim(decision_text) then return jsonb_build_object('status','saved','version',current_row.version); end if;
 if expected_version is distinct from current_row.version then
  return jsonb_build_object('status','conflict','version',current_row.version,'previous',current_row.decision);
 end if;
 select jsonb_agg(d order by d->>'topic') into related_rows from jsonb_array_elements(private.effective_office_decisions(wid)) d
 where d->>'topic'<>topic_key and exists(
  select from regexp_split_to_table(lower(concat_ws(' ',topic_key,decision_text)), '[^[:alnum:]]+') w
  where length(w)>=4 and w not in ('with','using','should','kullan','için','olsun','from','always')
    and w=any(regexp_split_to_array(lower(concat_ws(' ',d->>'topic',d->>'decision')),'[^[:alnum:]]+'))
 );
 if related_rows is not null then
  proof:=md5(jsonb_build_array(wid,topic_key,decision_text,current_row.version,related_rows)::text);
  if confirmation is distinct from proof then
   return jsonb_build_object('status','overlap','confirmation',proof,'related',related_rows);
  end if;
 end if;
 if (source_run_id is not null or source_message_id is not null) and not exists (
  select from private.task_directives where workspace_id=wid and run_id=source_run_id and id=source_message_id
   and share and kind='decision_candidate'
 ) then raise exception 'A shared decision candidate is required'; end if;
 insert into private.office_decisions(workspace_id,topic,version,decision,author,source_run,source_message)
 values(wid,topic_key,coalesce(current_row.version,0)+1,trim(decision_text),auth.uid(),source_run_id,source_message_id);
 return jsonb_build_object('status','saved','version',coalesce(current_row.version,0)+1);
end $$;
revoke all on function public.save_office_decision(text,text,text,integer,text,uuid,text) from public,anon,authenticated;
grant execute on function public.save_office_decision(text,text,text,integer,text,uuid,text) to authenticated;

create function public.worker_office_memory(wid text,rid text,worker_actor uuid,worker_lease uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select from public.workspace_background_jobs where workspace_id=wid and run_id=rid
   and created_by=worker_actor and lease_token=worker_lease and status='running' and lease_expires_at>now())
   or not exists(select from public.workspace_members where workspace_id=wid and user_id=worker_actor) then
  raise exception 'Invalid lease' using errcode='42501';
 end if;
 return private.effective_office_decisions(wid);
end $$;
revoke all on function public.worker_office_memory(text,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.worker_office_memory(text,text,uuid,uuid) to anon,service_role;
