import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PGlite} from '@electric-sql/pglite';
import {initializeOfficeTestDb} from './office-test-db.mjs';
import {directiveContext} from '../lib/run-worker.mjs';
import {reportedCostMicros} from '../team-plan.js';

test('an unknown or missing price never becomes zero; genuine zero remains zero',()=>{
 for(const rows of [[],[{}],[{costMicros:null}],[{costMicros:7},{}]]) assert.equal(reportedCostMicros(rows),null);
 assert.equal(reportedCostMicros([{costMicros:0}]),0);
 assert.equal(reportedCostMicros([{costMicros:7},{costMicros:3}]),10);
});

test('durable scoped directives survive reopen, isolate recipients, resolve conflicts and reject duplicate delivery',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'office-c-'));
 const actor=crypto.randomUUID(),wid='workspace-c',rid='run';
 let db=new PGlite(dir);
 const q=async(sql,args=[])=>(await db.query(sql,args)).rows;
 const login=()=>db.exec("set role authenticated;set request.jwt.claim.sub='"+actor+"'");
 const send=async(id,text,spread=true,confirmation=null)=>(await q('select send_task_directive($1,$2,$3,$4,$5,$6,$7,$8) as d',[wid,rid,'front','staff-1',id,text,spread,confirmation]))[0].d;
 const tasks=['front','api','qa','logo'].map((id,index)=>({id,assigneeId:'staff-'+(index+1),title:id,status:'Planned',dependsOn:id==='qa'?['front']:[]}));
 const state={id:rid,title:'Checkout',status:'Running',tasks};
 try{
  await initializeOfficeTestDb(db);
  await q('insert into auth.users values ($1)',[actor]);
  await q('insert into workspaces values ($1)',[wid]);
  await q("insert into workspace_members values ($1,$2,'owner')",[wid,actor]);
  await q('insert into workspace_snapshots values ($1,$2)',[wid,{employees:tasks.map((t,i)=>({id:t.assigneeId,role:['Frontend','Backend','QA','Artist'][i]}))}]);
  await login();
  await q('select enqueue_workspace_background_run($1,$2,$3,$4)',[wid,rid,state,actor]);
  const id=crypto.randomUUID(),note='From now on use Stripe Checkout.';
  const first=await send(id,note);
  assert.equal(first.kind,'decision_candidate');
  const events=await q('select * from workspace_events_since($1,0,100)',[wid]);
  assert.equal(events.at(-1).event_type,'run.updated');
  assert.ok(!JSON.stringify(events).includes(note));
  assert.deepEqual(first.targets,{front:'staff-1',api:'staff-2',qa:'staff-3'});
  await db.close();db=new PGlite(dir);await login();
  assert.deepEqual(await send(id,note),first);
  const get=async()=>(await q('select state from workspace_runs where workspace_id=$1',[wid]))[0].state;
  assert.match(directiveContext(await get(),tasks[1]),/Stripe/);
  assert.equal(directiveContext(await get(),tasks[3]),'');
  assert.equal(directiveContext(await get(),{...tasks[1],assigneeId:'staff-4'}),'');
  await assert.rejects(send(id,'Changed payload'),/key reused/);
  const duplicate=crypto.randomUUID();
  assert.deepEqual(await send(duplicate,note),first);
  assert.equal((await get()).directives.length,1);
  const id2=crypto.randomUUID(),update='Use PayPal instead.';
  const conflict=await send(id2,update,false);
  assert.equal(conflict.status,'conflict');assert.deepEqual(conflict.previous,[note]);
  assert.equal((await get()).directives.length,1);
  assert.equal((await send(id2,update,false,'stale')).status,'conflict');
  assert.deepEqual((await send(id2,update,false,conflict.confirmation)).targets,{front:'staff-1'});
  assert.deepEqual(await send(duplicate,note),first);
  assert.doesNotMatch(directiveContext(await get(),tasks[0]),/Stripe/);
  assert.match(directiveContext(await get(),tasks[1]),/Stripe/);
  await db.exec('reset role');
  await q('update workspace_runs set state=$1 where workspace_id=$2',[state,wid]);
  assert.equal((await get()).directives.length,2);
  const lease=crypto.randomUUID();
  await q("update workspace_background_jobs set status='running',lease_token=$2,lease_expires_at=now()+interval '1 minute' where workspace_id=$1",[wid,lease]);
  await login();
  const before=await get();
  const mid=crypto.randomUUID(),text='Use the final layout.';
  const challenge=await send(mid,text,false);
  assert.equal((await send(mid,text,false,challenge.confirmation)).status,'delivered');
  await db.exec('reset role;set role anon');
  const result=await q("select save_studio_job_step($1,$2,$3,'stale-output','task.completed',$4,$5,$6) as applied",[wid,rid,lease,{taskId:'front'},{...before,tasks:before.tasks.map(t=>({...t,status:'Done'}))},actor]);
  assert.equal(result[0].applied,false);
  await db.exec('reset role');
  await login();
  assert.equal((await get()).tasks[0].status,'Planned');
  assert.match(directiveContext(await get(),tasks[0]),/final layout/);
  assert.equal((await q("select count(*)::int as n from workspace_run_events where event_type='directive.delivered'"))[0].n,3);
  await db.exec("set request.jwt.claim.sub='"+crypto.randomUUID()+"'");
  await assert.rejects(send(id,note),/Access denied/);
 }finally{await db.close();await rm(dir,{recursive:true,force:true});}
});

test('office memory preserves revisions, requires conflict review, isolates workspaces and checks worker lease',async()=>{
 const db=new PGlite(), actor=crypto.randomUUID(), member=crypto.randomUUID(), wid='workspace-memory', rid='job';
 const query=async(sql,args=[])=>(await db.query(sql,args)).rows;
 const value=async(sql,args=[])=>Object.values((await query(sql,args))[0])[0];
 const role=async id=>db.exec("reset role;set role authenticated;set request.jwt.claim.sub='"+id+"'");
 const save=(topic,text,version=null,confirmation=null)=>value(
  'select save_office_decision($1,$2,$3,$4,null,null,$5)',[wid,topic,text,version,confirmation]);
 try {
  await initializeOfficeTestDb(db);
  await query('insert into auth.users values ($1),($2)',[actor,member]);
  await query("insert into workspaces values ($1),('workspace-other')",[wid]);
  await query("insert into workspace_members values ($1,$2,'owner'),($1,$3,'member')",[wid,actor,member]);
  await role(actor);
  assert.deepEqual(await save('payment','Use Stripe Checkout'),{status:'saved',version:1});
  assert.deepEqual(await save('payment','Use PayPal'),{status:'conflict',version:1,previous:'Use Stripe Checkout'});
  const suspicious=await save('checkout-flow','Disable Stripe Checkout');
  assert.equal(suspicious.status,'overlap');
  assert.equal((await value('select office_memory($1)',[wid])).length,1);
  assert.deepEqual(await save('payment','Use PayPal',1),{status:'saved',version:2});
  assert.equal((await save('payment','Use Braintree',1)).status,'conflict');
  assert.equal((await value('select office_memory($1)',[wid]))[0].decision,'Use PayPal');
  await assert.rejects(value("select office_memory('workspace-other')"),/Access denied/);
  await query('select enqueue_workspace_background_run($1,$2,$3,$4)',[wid,rid,{id:rid,status:'Running',tasks:[{id:'task'}]},actor]);
  await role(member);
  await assert.rejects(save('payment','New direction',2),/Access denied/);
  assert.equal((await value('select office_memory($1)',[wid]))[0].version,2);
  await db.exec('reset role');
  assert.equal(await value('select count(*)::int from private.office_decisions'),2);
  const lease=crypto.randomUUID();
  await query("update workspace_background_jobs set status='running',lease_token=$1,lease_expires_at=now()+interval '1 minute'",[lease]);
  await db.exec('set role anon');
  await assert.rejects(value('select worker_office_memory($1,$2,$3,$4)',[wid,rid,actor,member]),/Invalid lease/);
  assert.equal((await value('select worker_office_memory($1,$2,$3,$4)',[wid,rid,actor,lease]))[0].decision,'Use PayPal');
 }finally{await db.close();}
});
