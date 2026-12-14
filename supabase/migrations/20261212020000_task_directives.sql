-- Message keys belong to an actor and a run; the server derives all recipients.
create table private.task_directives (
  workspace_id text not null, run_id text not null, id uuid not null, actor uuid not null,
  source_task text not null, source_employee text not null, body text not null,
  share boolean not null, kind text not null, targets jsonb not null, original_targets jsonb not null,
  created_at timestamptz not null default now(),
  primary key(workspace_id,run_id,id),
  foreign key(workspace_id,run_id) references public.workspace_runs(workspace_id,run_id) on delete cascade
);
revoke all on private.task_directives from public,anon,authenticated;

create function private.restore_task_directives() returns trigger
language plpgsql security definer set search_path='' as $$
declare items jsonb;
begin
 select jsonb_agg(jsonb_build_object('id',id,'text',body,'targets',targets,'kind',kind) order by created_at,id)
 into items from private.task_directives where workspace_id=new.workspace_id and run_id=new.run_id and targets<>'{}';
 new.state:=new.state-'directives';
 if items is not null then new.state:=jsonb_set(new.state,'{directives}',items); end if;
 return new;
end $$;
revoke all on function private.restore_task_directives() from public,anon,authenticated;
create trigger restore_task_directives before insert or update of state on public.workspace_runs
for each row execute function private.restore_task_directives();

create function public.send_task_directive(wid text,rid text,tid text,employee text,message_id uuid,body_text text,
 spread boolean,confirmation text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 r public.workspace_runs%rowtype; previous private.task_directives%rowtype; src jsonb; t jsonb; person jsonb;
 bindings jsonb:='{}'; prior_ids uuid[]; conflicts jsonb; token text; category text; active_job text;
 roster jsonb; subject text; specification jsonb:='[]'; actor_id uuid:=auth.uid();
begin
 if actor_id is null or not private.is_workspace_member(wid) then raise exception 'Access denied' using errcode='42501'; end if;
 if nullif(tid,'') is null or nullif(employee,'') is null or message_id is null or spread is null or length(trim(body_text)) not between 1 and 1600 or body_text is null then raise exception 'Invalid message'; end if;
 select status into active_job from public.workspace_background_jobs where workspace_id=wid and run_id=rid for update;
 select * into r from public.workspace_runs where workspace_id=wid and run_id=rid for update;
 if not found or (r.created_by<>actor_id and not private.can_manage_workspace(wid)) then raise exception 'Access denied' using errcode='42501'; end if;
 select * into previous from private.task_directives where workspace_id=wid and run_id=rid and id=message_id;
 if found then
  if previous.actor<>actor_id or previous.body<>body_text or previous.source_task<>tid or previous.source_employee<>employee or previous.share<>spread then raise exception 'Message key reused'; end if;
  return jsonb_build_object('status','delivered','targets',previous.original_targets,'kind',previous.kind);
 end if;
 if active_job is null or r.status not in ('running','needs_attention') then raise exception 'Run no longer accepts task messages'; end if;
 select value into src from jsonb_array_elements(r.state->'tasks') where value->>'id'=tid and value->>'assigneeId'=employee and value->>'status'<>'Done';
 if src is null or coalesce(src->>'capability','text') not in ('text','source-research') then raise exception 'Task changed or completed'; end if;
 select data->'employees' into roster from public.workspace_snapshots where workspace_id=wid;
 if not exists(select from jsonb_array_elements(roster) e where e->>'id'=employee) then raise exception 'Employee no longer available'; end if;
 for t in select value from jsonb_array_elements(r.state->'tasks') where value->>'status'<>'Done' loop
  select value into person from jsonb_array_elements(roster) where value->>'id'=t->>'assigneeId';
  if person is null or coalesce(t->>'capability','text') not in ('text','source-research') then continue; end if;
  subject:=lower(concat_ws(' ',person->>'role',t->>'title',t->>'deliverable'));
  if t->>'id'=tid or (spread and (
    (t->'dependsOn') ? tid or (src->'dependsOn') ? (t->>'id')
    or (length(person->>'role')>=3 and strpos(lower(body_text),lower(person->>'role'))>0)
    or exists(select from regexp_split_to_table(lower(body_text),'[^[:alnum:]]+') word
       where length(word)>=5 and word not in ('please','should','would','using','there','their','these','about','görev','görevi','bundan','sonra','kullan','olsun','lütfen')
       and word=any(regexp_split_to_array(subject,'[^[:alnum:]]+')))
    or (lower(body_text) ~ '(checkout|stripe|paypal|ödeme|payment|endpoint|schema|şema)' and subject ~ '(backend|back.end|quality assurance|test|\mqa\M|checkout|ödeme)')
  )) then bindings:=bindings || jsonb_build_object(t->>'id',t->>'assigneeId');
   if (lower(body_text) like '%stripe%' and subject like '%paypal%') or (lower(body_text) like '%paypal%' and subject like '%stripe%') then
    specification:=specification || jsonb_build_array(t->>'title' || ' · ' || coalesce(t->>'deliverable',''));
   end if;
  end if;
 end loop;
 select array_agg(id order by id),jsonb_agg(body order by id) into prior_ids,conflicts from private.task_directives d
 where workspace_id=wid and run_id=rid and exists(select from jsonb_object_keys(bindings) k where d.targets ? k);
 if prior_ids is not null or specification<>'[]' then
  token:=md5(jsonb_build_array(message_id,tid,employee,body_text,spread,bindings,prior_ids,specification)::text);
  if confirmation is distinct from token then return jsonb_build_object('status','conflict','confirmation',token,'previous',coalesce(conflicts,'[]')||specification,'targets',bindings); end if;
 end if;
 if (select count(*) from private.task_directives where workspace_id=wid and run_id=rid)>=64 then raise exception 'Run message limit reached'; end if;
 category:=case when lower(body_text) ~ '(artık|bundan sonra|kalıcı|always|from now on|standardize|standardise)' then 'decision_candidate' else 'task_note' end;
 update private.task_directives set targets=targets-array(select jsonb_object_keys(bindings))
 where workspace_id=wid and run_id=rid and id=any(prior_ids);
 insert into private.task_directives(workspace_id,run_id,id,actor,source_task,source_employee,body,share,kind,targets,original_targets)
 values(wid,rid,message_id,actor_id,tid,employee,body_text,spread,category,bindings,bindings);
 update public.workspace_runs set state=state,revision=revision+1,updated_at=now() where workspace_id=wid and run_id=rid;
 insert into public.workspace_run_events(workspace_id,run_id,event_key,actor_user_id,event_type,payload)
 values(wid,rid,'directive:'||message_id,actor_id,'directive.delivered',jsonb_build_object('id',message_id,'targets',bindings));
 return jsonb_build_object('status','delivered','targets',bindings,'kind',category);
end $$;
revoke all on function public.send_task_directive(text,text,text,text,uuid,text,boolean,text) from public,anon,authenticated;
grant execute on function public.send_task_directive(text,text,text,text,uuid,text,boolean,text) to authenticated;

-- A note may arrive while a provider is generating. Fence the old turn at its
-- checkpoint so an obsolete answer cannot complete the task or enter peer history.
alter function public.save_studio_job_step(text,text,uuid,text,text,jsonb,jsonb,uuid) rename to save_studio_peer_step;
alter function public.save_studio_peer_step(text,text,uuid,text,text,jsonb,jsonb,uuid) set schema private;
revoke all on function private.save_studio_peer_step(text,text,uuid,text,text,jsonb,jsonb,uuid) from public,anon,authenticated,service_role;

create function public.save_studio_job_step(target_workspace_id text,target_run_id text,supplied_lease_token uuid,event_key_value text,
 event_type_value text,event_payload jsonb,run_state_value jsonb,actor_user_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare latest jsonb; old_context jsonb; new_context jsonb; subject text:=event_payload->>'taskId';
begin
 perform 1 from public.workspace_background_jobs where workspace_id=target_workspace_id and run_id=target_run_id
  and created_by=actor_user_id and status='running' and lease_token=supplied_lease_token and lease_expires_at>now() for update;
 if not found then raise exception 'Invalid lease' using errcode='42501'; end if;
 if subject is not null and event_type_value in ('task.started','task.completed','task.research_completed','peer.asked','peer.answered','peer.closed','peer.blocked') then
  select state into latest from public.workspace_runs where workspace_id=target_workspace_id and run_id=target_run_id for update;
  select jsonb_agg(d order by d->>'id') into old_context from jsonb_array_elements(run_state_value->'directives') d where d->'targets' ? subject;
  select jsonb_agg(d order by d->>'id') into new_context from jsonb_array_elements(latest->'directives') d where d->'targets' ? subject;
  if old_context is distinct from new_context then
   perform private.save_studio_peer_step(target_workspace_id,target_run_id,supplied_lease_token,event_key_value,'task.context_updated',
     jsonb_build_object('taskId',subject,'supersededEvent',event_type_value),latest,actor_user_id);
   return false;
  end if;
 end if;
 return private.save_studio_peer_step(target_workspace_id,target_run_id,supplied_lease_token,event_key_value,event_type_value,event_payload,run_state_value,actor_user_id);
end $$;
revoke all on function public.save_studio_job_step(text,text,uuid,text,text,jsonb,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.save_studio_job_step(text,text,uuid,text,text,jsonb,jsonb,uuid) to anon,service_role;
