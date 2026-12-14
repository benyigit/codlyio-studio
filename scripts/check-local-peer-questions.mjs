// Run with LM Studio listening on loopback and qwen3-8b loaded.
// Each turn opens a fresh connection to the same disk-backed PostgreSQL test database.
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PGlite} from '@electric-sql/pglite';
import {initializeOfficeTestDb} from '../tests/office-test-db.mjs';
import assert from 'node:assert/strict';
import {handleBackgroundRuns} from '../lib/background-runs-handler.mjs';
import { createRunWorker } from '../lib/run-worker.mjs';

const field='schema_'+crypto.randomUUID().slice(0,8);
let state={id:'demo',title:'Document the internal user-list contract',tasks:[{
  id:'schema',assigneeId:'staff-1',title:'Obtain the exact response field name from Backend and document it. The field name must be confirmed by Backend.',status:'Planned'
}]};
const officeCode='policy_'+crypto.randomUUID().slice(0,8);
const ticketCode='release_'+crypto.randomUUID().slice(0,8);
state.tasks.push({id:'release',assigneeId:'staff-2',title:'Return both exact identifiers: the release tag from the user task note and the policy tag from approved office decisions.',dependsOn:['schema'],status:'Planned'});
const employees=[
  {id:'staff-1',name:'Frontend',role:'Frontend',department:'UI'},
  {id:'staff-2',name:'Backend',role:'Backend',department:'API',instructions:'The exact confirmed response field name is '+field+'.'}
];
const dir=await mkdtemp(join(tmpdir(),'codlyio-model-run-'));
console.log('Test database',dir);
const actor='11111111-1111-4111-8111-111111111111', wid='workspace-local-test';
let db=new PGlite(dir);
await initializeOfficeTestDb(db);
await db.query('insert into auth.users values ($1)',[actor]);
await db.query('insert into workspaces values ($1)',[wid]);
await db.query("insert into workspace_members values ($1,$2,'owner')",[wid,actor]);
await db.query('insert into workspace_snapshots values ($1,$2)',[wid,{employees}]);
await db.exec("set role authenticated;set request.jwt.claim.sub='"+actor+"'");
await db.query('select enqueue_workspace_background_run($1,$2,$3,$4)',[wid,state.id,state,actor]);
await db.query("select save_office_decision($1,'release-policy',$2)",[wid,'The exact policy tag is '+officeCode]);
const directive=await handleBackgroundRuns(new Request('https://local.test/api/runs',{method:'POST',
 body:JSON.stringify({operation:'directive',workspaceId:wid,runId:state.id,taskId:'schema',employeeId:'staff-1',
 messageId:crypto.randomUUID(),spread:true,text:'Release tag for this task: '+ticketCode+'. Include it in the release step.'})}),
 {authorize:async()=>({db:{async rpc(_,a){
   const result=await db.query('select send_task_directive($1,$2,$3,$4,$5,$6,$7,$8) as d',[a.wid,a.rid,a.tid,a.employee,a.message_id,a.body_text,a.spread,a.confirmation]);
   return {data:result.rows[0].d};
 }}})});
assert.deepEqual((await directive.json()).targets,{schema:'staff-1',release:'staff-2'});
await db.close();
const client={from(){},async rpc(_,a){
 await db.query('select save_studio_job_step($1,$2,$3,$4,$5,$6,$7,$8)',[wid,state.id,a.supplied_lease_token,a.event_key_value,a.event_type_value,a.event_payload,a.run_state_value,actor]);
 console.log(a.event_type_value);
 return {data:true};
}};
const worker=createRunWorker({client,env:{},loadMemory:async({wid,rid,worker_actor,worker_lease})=>
 (await db.query('select worker_office_memory($1,$2,$3,$4) as decisions',[wid,rid,worker_actor,worker_lease])).rows[0].decisions,routeVault:{get:async()=>({
  provider:'OpenAI-compatible',model:'qwen3-8b',baseUrl:'https://api.openai.com/v1',apiKey:'fixture'
})},call:async(route,messages)=>{
  const input=structuredClone(messages);
  input.at(-1).content+='\n/no_think';
  const response=await fetch('http://127.0.0.1:1234/v1/chat/completions',{
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({model:route.model,messages:input,temperature:0,max_tokens:750}),signal:route.signal
  });
  assert.ok(response.ok,'Local model HTTP '+response.status);
  const result=await response.json();
  const text=result.choices[0].message.content.replace(/<think>[\s\S]*?<\/think>/g,'').trim();
  console.log(route.employeeId,text.slice(0,300));
  return {text,usage:result.usage};
}});
for(let i=0;i<6 && state.tasks.some(t=>t.status!=='Done') && state.status!=='Needs attention';i++){
  db=new PGlite(dir);
  const ticket=(await db.query("select body->>'dispatch' as token from net.http_request_queue order by id desc limit 1")).rows[0].token;
  const delivery=(await db.query('select receive_studio_job($1) as d',[ticket])).rows[0].d;
  await worker.runOne({...delivery,snapshot:{employees}});
  await db.close();
  db=new PGlite(dir);
  state=(await db.query('select state from workspace_runs where workspace_id=$1 and run_id=$2',[wid,state.id])).rows[0].state;
  await db.close();
}
assert.equal(state.peerQuestions?.[0]?.recipient,'staff-2');
assert.equal(state.peerQuestions[0].status,'answered');
assert.ok(state.peerQuestions[0].answer.includes(field));
assert.ok(state.tasks[0].output?.includes(field));

assert.ok(state.tasks[1].output?.includes(ticketCode),'Backend release step must use the propagated user note');
assert.ok(state.tasks[1].output?.includes(officeCode),'Backend must also read the approved office memory');
