import test from 'node:test';
import assert from 'node:assert/strict';
import {handleBackgroundRuns} from '../lib/background-runs-handler.mjs';

const goal={id:'goal-A',title:'Make a report',tasks:[{id:'task-A',title:'Research',assigneeId:'staff-1',status:'Planned'}]};
const request=(body)=>new Request('https://studio.codlyio.com/api/runs',{method:'POST',body:JSON.stringify({workspaceId:'workspace-A',...body})});

test('only authenticated workspace members can enqueue valid plans',async()=>{
 let queued=0,dispatched=0;
 const authorize=async()=>({id:'user-A',workspace:{employees:[{id:'staff-1'}]},db:{rpc:async(name,args)=>{queued++;assert.equal(name,'enqueue_workspace_background_run');assert.equal(args.actor_user_id,'user-A');return {data:true,error:null};}}});
 const accepted=await handleBackgroundRuns(request({operation:'enqueue',goal}),{authorize,onQueued:()=>{dispatched++;}});
 assert.equal(accepted.status,202);assert.equal(queued,1);assert.equal(dispatched,1);
 const denied=await handleBackgroundRuns(request({operation:'enqueue',goal}),{authorize:async()=>{throw Object.assign(new Error('Denied'),{status:403});}});assert.equal(denied.status,403);
 const invalid=await handleBackgroundRuns(request({operation:'enqueue',goal:{...goal,tasks:[{...goal.tasks[0],assigneeId:'staff-99'}]}}),{authorize});assert.equal(invalid.status,400);
});

test('unauthenticated calls do not enqueue work',async()=>{
 let called=0;
 const response=await handleBackgroundRuns(request({operation:'enqueue',goal}),{authorize:async()=>{called++;throw Object.assign(new Error('Sign in'),{status:401});}});
 assert.equal(response.status,401);assert.equal(called,1);
});

test('device-local employees and managers stay on their connected device', async () => {
  for (const deviceEmployeeId of ['staff-0', 'staff-1']) {
    const employees = ['staff-0', 'staff-1'].map(id => ({id, provider:id === deviceEmployeeId ? 'LM Studio' : 'Anthropic'}));
    const authorize = async () => ({id:'user-A', workspace:{employees}});
    const response = await handleBackgroundRuns(request({operation:'enqueue', goal}), {authorize});
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /local model/i);
  }
});

test('connected-app actions remain in the interactive approval flow',async()=>{
 let queued=0,dispatched=0;
 const authorize=async()=>({id:'user-A',workspace:{employees:[{id:'staff-1'}]},db:{rpc:async()=>{queued++;return {data:true,error:null};}}});
 const external={...goal,tasks:[{...goal.tasks[0],useConnections:true}]};
 const response=await handleBackgroundRuns(request({operation:'enqueue',goal:external}),{authorize,onQueued:()=>{dispatched++;}});
 assert.equal(response.status,409);assert.equal(queued,0);assert.equal(dispatched,0);
});

test('an existing queued or finished run returns its durable state and does not wake a worker twice',async()=>{
 for(const finished of [false,true]){
  const stored={...goal,status:finished?'Done':'Running',tasks:[{...goal.tasks[0],status:'Done',output:'Retained'}]};
  const query={select(){return this},eq(){return this},maybeSingle:async()=>({data:{state:stored}})};
  const db={from:()=>query,rpc:async()=>finished?{error:{message:'This run is already finished'}}:{data:false}};
  const response=await handleBackgroundRuns(request({operation:'enqueue',goal}),{authorize:async()=>({id:'user-A',workspace:{employees:[{id:'staff-1'}]},db}),onQueued:()=>assert.fail('redundant dispatch')});
  assert.equal(response.status,200);assert.deepEqual(await response.json(),{queued:false,run:stored});
 }
});

test('queued task notes are limited to one employee; online spread remains explicit',async()=>{
 const calls=[];
 const authorize=async()=>({id:'user-A',workspace:{employees:[{id:'staff-1'}]},db:{rpc:async(name,args)=>{calls.push({name,args});return {data:{status:'delivered',targets:{'task-A':'staff-1'}},error:null};}}});
 const base={operation:'directive',runId:'goal-A',taskId:'task-A',employeeId:'staff-1',text:'A task note',messageId:'b54dcccb-afc5-41ea-b00b-9b9120d48601'};
 const queued=await handleBackgroundRuns(request({...base,deliveryMode:'queued',spread:false}),{authorize});
 assert.equal(queued.status,200);
 assert.equal(calls.length,1);
 assert.equal(calls[0].name,'send_task_directive');
 assert.equal(calls[0].args.message_id,base.messageId);
 for(const body of [{...base,deliveryMode:'queued',spread:true},{...base,deliveryMode:'other',spread:false}]){
  const rejected=await handleBackgroundRuns(request(body),{authorize});
  assert.equal(rejected.status,400);
 }
 assert.equal(calls.length,1);
 const online=await handleBackgroundRuns(request({...base,spread:true}),{authorize});
 assert.equal(online.status,200);
 assert.equal(calls.length,2);
});
