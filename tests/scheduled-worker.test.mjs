import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {parseWorkflowSchedule} from '../lib/workflow-schedule.mjs';
import {handleRunWorker} from '../lib/run-worker.mjs';
import {encryptModelKey} from '../lib/model-route-vault.mjs';

const actor = '11111111-1111-4111-8111-111111111111';
const wid = 'workspace-schedule';
const employee = {id:'staff-0',provider:'Anthropic',model:'demo',name:'M',department:'Management'};
const migration = name => readFile(new URL('../supabase/migrations/'+name+'.sql',import.meta.url),'utf8');

test('custom daily and weekly schedules reject unsupported or ambiguous expressions', () => {
  assert.deepEqual(parseWorkflowSchedule('Cron 30 8 * * 1-3,5'),[510,[1,2,3,5]]);
  assert.deepEqual(parseWorkflowSchedule('Mondays at 09:00'),[540,[1]]);
  for(const bad of ['Cron 99 8 * * 1','Cron * * * * *','Cron 3 7 * * 5-1','Cron 3 7 * * 1-2-3']) assert.throws(()=>parseWorkflowSchedule(bad));
});

test('scheduled work is created once, claimed once and checkpointed across a real database lease',async()=>{
  const db=new PGlite();
  const one=async(sql,args=[]) => Object.values((await db.query(sql,args)).rows[0])[0];
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role;create schema private;create schema auth;create schema net;create schema cron;
      create table auth.users(id uuid primary key);create table public.workspaces(id text primary key);
      create table public.workspace_members(workspace_id text,user_id uuid,role text);
      create table public.workspace_snapshots(workspace_id text,data jsonb);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function private.is_workspace_member(w text) returns boolean language sql stable as $$select exists(select from public.workspace_members where workspace_id=w and user_id=auth.uid())$$;
      create function private.can_manage_workspace(w text) returns boolean language sql stable as $$select exists(select from public.workspace_members where workspace_id=w and user_id=auth.uid() and role in ('owner','admin'))$$;
      create table net.http_request_queue(id bigserial primary key,body jsonb);create table net._http_response(id bigint);
      create function net.http_post(url text,body jsonb,timeout_milliseconds integer) returns bigint language sql as $$insert into net.http_request_queue(body) values ($2) returning id$$;
      create function cron.schedule(text,text,text) returns bigint language sql as $$select 1::bigint$$;`);
    for (const name of ['20261105194310_workspace_run_ledger','20261105223909_encrypted_employee_model_routes','20261106230000_background_run_queue','20261107090000_background_run_owner_guard','20261204022358_scoped_worker_dispatch','20261204022405_recurring_studio_workflows','20261204023449_preserve_resumed_work']) {
      await db.exec((await migration(name)).replace(/^create extension .*?;$/gm,''));
    }
    await db.query("insert into auth.users values($1)",[actor]);
    await db.query("insert into public.workspaces values($1)",[wid]);
    await db.query("insert into public.workspace_members values($1,$2,'owner')",[wid,actor]);
    await db.query("insert into public.workspace_snapshots values($1,$2)",[wid,{employees:[employee]}]);
    await db.query("select public.save_employee_model_route($1,'staff-0','Anthropic','demo','https://api.anthropic.com','encrypted-fixture',$2)",[wid,actor]);
    await db.exec("set role authenticated;set request.jwt.claim.sub='"+actor+"'");
    await db.query("select public.configure_studio_workflow($1,'flow-test',true,'Weekly report','Summarize recent work','Mondays at 09:00','America/New_York',array[1],540)",[wid]);
    await assert.rejects(db.exec('select lease_token from public.workspace_background_jobs'),/permission denied/i);
    await db.exec("reset role;update public.studio_recurring_workflows set next_due=now()-interval '1 minute';select private.run_due_studio_workflows();select private.run_due_studio_workflows()");
    assert.equal(await one('select count(*)::int from public.workspace_runs'),1);
    const wake=()=>one("select (body->>'dispatch') from net.http_request_queue order by id desc limit 1");
    const tick=await wake();
    await db.exec('set role anon');
    const delivery=await one('select public.receive_studio_job($1)',[tick]);
    assert.equal(delivery.routes[0].employeeId,'staff-0');
    await assert.rejects(db.query('select public.receive_studio_job($1)',[tick]),/Invalid dispatch/i);
    const j=delivery.job;
    const save=(event,state,lease=j.lease_token)=>one('select public.save_studio_job_step($1,$2,$3,gen_random_uuid()::text,$4,\'{}\',$5,$6)',[wid,j.run_id,lease,event,state,actor]);
    await assert.rejects(save('task.started',j.run_state,actor),/Invalid lease/i);
    await save('task.started',j.run_state);
    const intermediate={...j.run_state,tasks:j.run_state.tasks.map(t=>({...t,status:'Done',output:'Report'}))};
    await save('task.completed',intermediate);
    await assert.rejects(save('task.completed',intermediate),/Invalid lease/i);
    await db.exec('reset role');
    const second=await wake();
    assert.notEqual(second,tick);
    await db.exec('set role anon');
    const final=await one('select public.receive_studio_job($1)',[second]);
    await save('run.finished',{...intermediate,status:'Done',finalReport:'Report'},final.job.lease_token);
    await db.exec('reset role');
    assert.equal(await one("select status from public.workspace_background_jobs"),'completed');
    assert.equal(await one("select status from public.workspace_runs"),'done');
    const completed={id:'completed',status:'Done',output:'First result',evidence:{kind:'model-generated'}};
    const waiting={id:'waiting',status:'Needs attention'};
    const recover={id:'resume-run',title:'Outcome',tasks:[completed,waiting],status:'Needs attention'};
    const stale={...recover,status:'Running',tasks:[{id:completed.id,status:'Planned'},{...waiting,status:'Planned',sourceUrls:['https://example.com/']}]};
    await db.query("insert into public.workspace_runs(workspace_id,run_id,created_by,status,state) values($1,$2,$3,'needs_attention',$4)",[wid,recover.id,actor,recover]);
    await db.exec('set role authenticated');
    const interactive=await db.query("select * from public.claim_workspace_run($1,$2,$3,$4)",[wid,recover.id,stale,actor]);
    assert.equal(interactive.rows[0].claimed,true);
    assert.deepEqual(interactive.rows[0].run_state.tasks[0],completed);
    assert.deepEqual(interactive.rows[0].run_state.tasks[1],stale.tasks[1]);
    await db.exec('reset role');
    await db.query("update public.workspace_runs set lease_expires_at=null,lease_token=null,status='needs_attention' where run_id=$1",[recover.id]);
    await db.exec('set role authenticated');
    await assert.rejects(db.query('select public.enqueue_workspace_background_run($1,$2,$3,$4)',[wid,recover.id,{...stale,tasks:[waiting]},actor]),/keep the latest completed steps/);
    assert.equal(await one('select public.enqueue_workspace_background_run($1,$2,$3,$4)',[wid,recover.id,stale,actor]),true);
    assert.equal(await one('select public.enqueue_workspace_background_run($1,$2,$3,$4)',[wid,recover.id,stale,actor]),false);
    await db.exec('reset role');
    const resumed=await one('select state from public.workspace_runs where run_id=$1',[recover.id]);
    assert.deepEqual(resumed.tasks[0],completed);
    assert.deepEqual(resumed.tasks[1],stale.tasks[1]);
    const next=await one("select private.next_workflow_time('2026-03-06 14:00:00Z','America/New_York',array[1,2,3,4,5],540)");
    assert.equal(new Date(next).toISOString(),'2026-03-09T13:00:00.000Z');
    await db.query('update public.workspace_snapshots set data=$1',[{employees:[employee],emergency:true}]);
    assert.equal(await one('select enabled from public.studio_recurring_workflows'),false);
  } finally { await db.close(); }
});

test('a valid dispatch uses only its assigned encrypted key and sends a minimal HTTP response',async()=>{
  const run='routine-flow-test-100';
  const route={workspaceId:wid,employeeId:'staff-0',provider:'Anthropic'};
  const env={CODLY_QUEUE_DISPATCH:'database',CODLY_MODEL_KEY_ENCRYPTION_KEY:'a'.repeat(64)};
  const client={from(){throw Error('unexpected table read');},async rpc(name,args){
    if(name==='receive_studio_job')return {data:{job:{workspace_id:wid,run_id:run,actor_user_id:actor,lease_token:actor,run_state:{id:run,title:'Status',tasks:[{id:'t',status:'Planned',assigneeId:'staff-0',title:'Write status'}]}},snapshot:{employees:[employee]},routes:[{...route,model:'demo',baseUrl:'https://api.anthropic.com',ciphertext:encryptModelKey('fixture',env.CODLY_MODEL_KEY_ENCRYPTION_KEY,route)}]}};
    assert.equal(name,'save_studio_job_step');assert.equal(args.supplied_lease_token,actor);return {data:true};
  }};
  const request=new Request('https://studio.codlyio.com/api/worker',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({dispatch:actor})});
  let calls=0;
  const response=await handleRunWorker(request,{env,client,call:async r=>{calls++;assert.equal(r.apiKey,'fixture');return {text:'OK'};}});
  assert.equal(calls,1);assert.deepEqual(await response.json(),{ok:true,worked:true});
});
