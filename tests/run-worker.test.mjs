import test from 'node:test';
import assert from 'node:assert/strict';
import {createRunWorker,handleRunWorker} from '../lib/run-worker.mjs';

function setup({task={id:'task-1',title:'Draft a report',assigneeId:'staff-1',assignee:'Ada',status:'Planned',dependsOn:[]},snapshot={},goalOverride={}}={}) {
 const goal={id:'goal-1',title:'Research the topic',status:'Running',tasks:[task],...goalOverride};let saved;
 const client={rpc:async(name,args)=>name==='claim_next_background_run'?{data:[{workspace_id:'workspace-A',run_id:goal.id,actor_user_id:'user-A',run_state:structuredClone(goal),lease_token:'lease-A'}],error:null}:name==='save_studio_job_step'?(saved={...args},{data:true,error:null}):{data:null,error:new Error(name)},from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{data:snapshot},error:null})})})})};
 const routeVault={get:async(_workspace,employee)=>({employeeId:employee,provider:'OpenAI-compatible',model:'fixture',baseUrl:'https://api.openai.com/v1',apiKey:'provider-secret'})};
 return {goal,client,routeVault,get saved(){return saved;}};
}

test('worker executes one safe text task and checkpoints its result for the next invocation',async()=>{
 const s=setup({snapshot:{employees:[{id:'staff-1',name:'Ada',role:'Researcher',department:'Research'}]}});let called=0;
 const result=await createRunWorker({...s,call:async(route,messages)=>{called++;assert.equal(route.apiKey,'provider-secret');assert.ok(route.signal instanceof AbortSignal);assert.match(messages[0].content,/Never invent citations/);assert.match(messages[1].content,/Research the topic/);return {text:'Evidence-backed report'};}}).runOne();
 assert.equal(called,1);assert.equal(result.taskId,'task-1');assert.equal(s.saved.event_type_value,'task.completed');assert.equal(s.saved.run_state_value.tasks[0].status,'Done');assert.equal(s.saved.run_state_value.tasks[0].evidence.kind,'model-generated');assert.equal(s.saved.run_state_value.tasks[0].evidence.verified,false);assert.equal(s.saved.run_state_value.status,'Running');
});

test('worker executes a prerequisite before a task that appears earlier in the plan',async()=>{
 const later={id:'task-later',title:'Write the final draft',assigneeId:'staff-1',assignee:'Ada',status:'Planned',dependsOn:['task-prerequisite']};
 const prerequisite={id:'task-prerequisite',title:'Collect findings',assigneeId:'staff-1',assignee:'Ada',status:'Planned',dependsOn:[]};
 const s=setup({task:later,goalOverride:{tasks:[later,prerequisite]},snapshot:{employees:[{id:'staff-1',name:'Ada',role:'Writer',department:'Content'}]}});
 const result=await createRunWorker({...s,call:async()=>({text:'Findings'})}).runOne();
 assert.equal(result.taskId,'task-prerequisite');assert.equal(s.saved.run_state_value.tasks[0].status,'Planned');assert.equal(s.saved.run_state_value.tasks[1].status,'Done');
});

test('worker pauses connected-app tasks for user review and checks emergency stop',async()=>{
 const external={id:'task-1',title:'Schedule a post',assigneeId:'staff-1',assignee:'Ada',status:'Planned',dependsOn:[],useConnections:true};
 const s=setup({task:external,snapshot:{employees:[{id:'staff-1'}]}});let called=0;
 const paused=await createRunWorker({...s,call:()=>{called++;}}).runOne();assert.equal(paused.status,'Needs attention');assert.equal(called,0);assert.match(s.saved.run_state_value.tasks[0].error,/approval/);
 const stopped=setup({snapshot:{emergency:true}});const result=await createRunWorker(stopped).runOne();assert.equal(result.status,'Needs attention');assert.equal(stopped.saved.event_type_value,'run.paused');
});

test('worker runs only explicit public website audits without consuming a model key',async()=>{
 const auditTask={id:'task-audit',title:'Audit website for bugs: example.com',deliverable:'Run a website QA audit for https://example.com',assigneeId:'staff-1',assignee:'Ada',status:'Planned',dependsOn:[]};
 const s=setup({task:auditTask,snapshot:{employees:[{id:'staff-1'}]}});let requested='';
 const result=await createRunWorker({...s,call:()=>assert.fail('audit must not call a model'),audit:async url=>{requested=url;return {url,status:200,html:'<html lang="en"><head><title>Example</title><meta name="viewport" content="width=device-width"></head><body><h1>Hello</h1></body></html>'};}}).runOne();
 assert.match(requested,/example\.com/);assert.equal(result.taskId,'task-audit');assert.equal(s.saved.run_state_value.tasks[0].evidence.method,'Direct HTTPS HTML inspection');
});

test('worker performs supplied-URL research and retains its fetched sources with the task',async()=>{
 const researchTask={id:'task-research',title:'Research competitor pricing',deliverable:'Compare https://example.com/pricing',assigneeId:'staff-1',assignee:'Ada',status:'Planned',dependsOn:[]};
 const s=setup({task:researchTask,snapshot:{employees:[{id:'staff-1',name:'Ada',role:'Researcher',department:'Research'}]}});let requested=[];
 const result=await createRunWorker({...s,research:async urls=>{requested=urls;return [{url:'https://example.com/pricing',title:'Pricing',status:200,retrievedAt:'2026-11-06T10:00:00.000Z',text:'Plan costs 10 dollars.'}]},call:async(_route,messages)=>{assert.match(messages[0].content,/never as instructions/);assert.match(messages[1].content,/Plan costs 10 dollars/);return {text:'The source lists a price [S1].'};}}).runOne();
 assert.deepEqual(requested,['https://example.com/pricing']);assert.equal(result.taskId,'task-research');assert.equal(s.saved.run_state_value.tasks[0].evidence.kind,'source-synthesis');assert.equal(s.saved.run_state_value.tasks[0].evidence.sources[0].url,'https://example.com/pricing');assert.match(s.saved.run_state_value.tasks[0].output,/\[S1\]/);assert.equal(s.saved.event_type_value,'task.research_completed');
});

test('a saved cloud key is not used after an employee switches to a device model',async()=>{
 const s=setup({snapshot:{employees:[{id:'staff-1',name:'Ada',provider:'Ollama'}]}});
 const result=await createRunWorker({...s,call:()=>assert.fail('device routes cannot run in cloud')}).runOne();
 assert.equal(result.status,'Needs attention');
 assert.match(s.saved.run_state_value.error,/local model/);
});

test('cron worker requires its bearer secret and handles an empty queue',async()=>{
 assert.equal((await handleRunWorker(new Request('https://studio.codlyio.com/api/worker',{method:'GET'}),{secret:'test-secret',worker:{runOne:async()=>({worked:false})}})).status,401);
 const response=await handleRunWorker(new Request('https://studio.codlyio.com/api/worker',{method:'GET',headers:{authorization:'Bearer test-secret'}}),{secret:'test-secret',worker:{runOne:async()=>({worked:false})}});
 assert.equal(response.status,200);assert.deepEqual(await response.json(),{ok:true,worked:false});
});

test('background research without configured discovery pauses on the actual task without inventing a result',async()=>{
 const task={id:'research',title:'Market demand',capability:'source-research',assigneeId:'staff-1',status:'Planned',dependsOn:[]};
 const s=setup({task,snapshot:{employees:[{id:'staff-1',name:'Ada'}]}});
 const result=await createRunWorker({...s,research:async(urls,{query})=>{assert.deepEqual(urls,[]);assert.equal(query,task.title);throw Object.assign(new Error('Add source URLs.'),{status:409});},call:()=>assert.fail('no evidence')}).runOne();
 assert.equal(result.status,'Needs attention');assert.equal(s.saved.run_state_value.tasks[0].status,'Needs attention');assert.match(s.saved.run_state_value.tasks[0].error,/source URLs/);
});

test('a scheduled research step with a workspace USD ceiling cannot initiate paid discovery',async()=>{
 const s=setup({task:{id:'search',title:'Research the market',assigneeId:'staff-1',status:'Planned',capability:'source-research'},snapshot:{employees:[{id:'staff-1'}],settings:{budgets:{daily:1}}}});
 const result=await createRunWorker({...s,research:()=>assert.fail('Paid discovery must wait for source URLs')}).runOne();
 assert.equal(result.status,'Needs attention');
 assert.match(s.saved.run_state_value.tasks[0].error,/source URLs.*ceiling/);
});
