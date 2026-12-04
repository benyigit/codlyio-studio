-- A checkpointed result has already been produced and can have a provider cost.
-- Retain it when an older device resumes through either run-claim entry point.
create function private.preserve_completed_studio_tasks() returns trigger
language plpgsql set search_path='' as $$
declare completed jsonb; merged_tasks jsonb; missing boolean;
begin
  if jsonb_typeof(old.state->'tasks') is distinct from 'array' then return new; end if;
  select jsonb_object_agg(t->>'id', t) into completed
    from jsonb_array_elements(old.state->'tasks') t
    where t->>'status'='Done' and nullif(t->>'id','') is not null;
  if completed is null then return new; end if;
  if jsonb_typeof(new.state->'tasks') is distinct from 'array' then
    raise exception 'Reload this run to keep the latest completed steps';
  end if;
  select exists(select 1 from jsonb_object_keys(completed) as done(id)
    where (select count(*) from jsonb_array_elements(new.state->'tasks') t where t->>'id'=done.id) <> 1)
    into missing;
  if missing then raise exception 'Reload this run to keep the latest completed steps'; end if;
  select jsonb_agg(coalesce(completed->(t->>'id'),t) order by ord) into merged_tasks
    from jsonb_array_elements(new.state->'tasks') with ordinality as steps(t,ord);
  new.state:=jsonb_set(new.state,'{tasks}',merged_tasks);
  return new;
end $$;
revoke all on function private.preserve_completed_studio_tasks() from public,anon,authenticated;
create trigger preserve_completed_studio_tasks before update of state on public.workspace_runs
for each row execute function private.preserve_completed_studio_tasks();
