create table public.studio_recurring_workflows (
  workspace_id text not null references public.workspaces(id) on delete cascade,
  id text not null check(id ~ '^flow-[a-zA-Z0-9-]{1,90}$'),
  configured_by uuid not null references auth.users(id) on delete cascade,
  name text not null check(length(name) between 1 and 160),
  prompt text not null check(length(prompt) between 1 and 6000),
  schedule text not null, time_zone text not null, weekdays integer[] not null, local_minute integer not null check(local_minute between 0 and 1439),
  enabled boolean not null default false,next_due timestamptz,last_run_id text,
  primary key(workspace_id,id)
);
alter table public.studio_recurring_workflows enable row level security;
revoke all on public.studio_recurring_workflows from public,anon,authenticated;
grant select on public.studio_recurring_workflows to authenticated;
create policy workflow_member_read on public.studio_recurring_workflows for select to authenticated using(private.is_workspace_member(workspace_id));
create index studio_workflows_due on public.studio_recurring_workflows(next_due) where enabled;

create function private.next_workflow_time(after_time timestamptz, zone_name text, day_list integer[], minute_number integer)
returns timestamptz language sql stable set search_path='' as $$
 select min(candidate) from (
   select (d::date + make_time(minute_number / 60,minute_number % 60,0)) at time zone zone_name as candidate
   from generate_series((after_time at time zone zone_name)::date::timestamp,((after_time at time zone zone_name)::date+8)::timestamp,interval '1 day') d
   where extract(dow from d)::integer=any(day_list)
 ) times where candidate > after_time;
$$;
revoke all on function private.next_workflow_time(timestamptz,text,integer[],integer) from public,anon,authenticated;

create function public.configure_studio_workflow(wid text, flow_id text, turn_on boolean,
  flow_name text, flow_prompt text, expression text, zone_name text, day_list integer[], minute_number integer)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); doc jsonb;
begin
  if actor is null or not private.can_manage_workspace(wid) then raise exception 'Workspace manager access required' using errcode='42501'; end if;
  if turn_on is not true then
    update public.studio_recurring_workflows set enabled=false,next_due=null where workspace_id=wid and id=flow_id;
    return;
  end if;
  if flow_id !~ '^flow-[a-zA-Z0-9-]{1,90}$' or length(expression)>100 or minute_number not between 0 and 1439
     or cardinality(day_list) not between 1 and 7 or exists(select 1 from unnest(day_list) n where n is null or n not between 0 and 6)
     or not exists(select 1 from pg_timezone_names where name=zone_name) then raise exception 'Invalid workflow schedule'; end if;
  select data into doc from public.workspace_snapshots where workspace_id=wid;
  if coalesce((doc->>'emergency')::boolean,false) then raise exception 'Emergency stop is active'; end if;
  if not exists(select 1 from private.employee_model_routes r cross join lateral jsonb_array_elements(doc->'employees') e
    where r.workspace_id=wid and r.employee_id='staff-0' and e->>'id'=r.employee_id and e->>'provider'=r.provider
    and e->>'model'=r.model and r.encrypted_api_key is not null) then raise exception 'Connect the Manager to a cloud model before scheduling'; end if;
  insert into public.studio_recurring_workflows(workspace_id,id,configured_by,name,prompt,schedule,time_zone,weekdays,local_minute,enabled,next_due)
    values(wid,flow_id,actor,flow_name,flow_prompt,expression,zone_name,day_list,minute_number,true,private.next_workflow_time(now(),zone_name,day_list,minute_number))
    on conflict(workspace_id,id) do update set configured_by=actor,name=excluded.name,prompt=excluded.prompt,schedule=excluded.schedule,
      time_zone=excluded.time_zone,weekdays=excluded.weekdays,local_minute=excluded.local_minute,enabled=true,next_due=excluded.next_due;
end $$;
revoke all on function public.configure_studio_workflow(text,text,boolean,text,text,text,text,integer[],integer) from public,anon,authenticated;
grant execute on function public.configure_studio_workflow(text,text,boolean,text,text,text,text,integer[],integer) to authenticated;

create function private.pause_stopped_workflows() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if coalesce((new.data->>'emergency')::boolean,false) then
    update public.studio_recurring_workflows set enabled=false,next_due=null where workspace_id=new.workspace_id and enabled;
  end if;
  return null;
end $$;
revoke all on function private.pause_stopped_workflows() from public,anon,authenticated;
create trigger pause_emergency_workflows after update of data on public.workspace_snapshots for each row execute function private.pause_stopped_workflows();

create function private.run_due_studio_workflows() returns void language plpgsql security definer set search_path='' as $$
declare f public.studio_recurring_workflows%rowtype; run_key text; task jsonb; doc jsonb; goal jsonb; manager jsonb;
begin
  for f in select * from public.studio_recurring_workflows where enabled and next_due<=now() order by next_due limit 30 for update skip locked loop
    select data into doc from public.workspace_snapshots where workspace_id=f.workspace_id;
    select e into manager from jsonb_array_elements(doc->'employees') e where e->>'id'='staff-0';
    if doc is null or manager is null or coalesce((doc->>'emergency')::boolean,false)
       or not exists(select 1 from public.workspace_members where workspace_id=f.workspace_id and user_id=f.configured_by and role in ('owner','admin')) then
      update public.studio_recurring_workflows set enabled=false,next_due=null where workspace_id=f.workspace_id and id=f.id;
      continue;
    end if;
    run_key:='routine-'||f.id||'-'||extract(epoch from f.next_due)::bigint;
    task:=jsonb_build_object('id',run_key||'-1','goalId',run_key,'title',f.prompt,'deliverable',f.prompt,'assigneeId','staff-0',
      'assignee',manager->>'name','department',manager->>'department','status','Planned','dependsOn','[]'::jsonb,'useConnections',false);
    goal:=jsonb_build_object('id',run_key,'title',f.name,'prompt',f.prompt,'workflowId',f.id,'executionMode','background',
      'status','Running','createdAt',now(),'approvedAt',now(),'tasks',jsonb_build_array(task));
    insert into public.workspace_runs(workspace_id,run_id,created_by,status,state)
      values(f.workspace_id,run_key,f.configured_by,'running',goal) on conflict do nothing;
    if found then
      insert into public.workspace_background_jobs(workspace_id,run_id,created_by) values(f.workspace_id,run_key,f.configured_by);
      insert into public.workspace_run_events(workspace_id,run_id,event_key,actor_user_id,event_type,payload)
        values(f.workspace_id,run_key,'workflow.scheduled',f.configured_by,'workflow.scheduled',jsonb_build_object('workflowId',f.id,'dueAt',f.next_due));
    end if;
    update public.studio_recurring_workflows set last_run_id=run_key,next_due=private.next_workflow_time(now(),f.time_zone,f.weekdays,f.local_minute)
      where workspace_id=f.workspace_id and id=f.id;
  end loop;
end $$;
revoke all on function private.run_due_studio_workflows() from public,anon,authenticated;
select cron.schedule('codlyio-recurring-workflows','* * * * *','select private.run_due_studio_workflows()');
