import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {handleActions,signAction,validateDecision} from '../lib/actions-handler.mjs';
import {composioUserId} from '../lib/composio-service.mjs';
const route={employeeId:'staff-1',provider:'OpenAI-compatible',model:'fixture',baseUrl:'https://api.openai.com/v1',apiKey:'model-dummy'};
const account={id:'ca_A',toolkit:'gmail',status:'ACTIVE',alias:'Work Gmail'};
const schema={tool_slug:'GMAIL_SEND_EMAIL',toolkit:'gmail',hasFullSchema:true,input_schema:{type:'object',properties:{recipient:{type:'string',format:'email'},body:{type:'string'}},required:['recipient','body'],additionalProperties:false}};
const decision={type:'action',summary:'Send the approved email',toolSlug:'GMAIL_SEND_EMAIL',accountId:account.id,arguments:{recipient:'fixture@example.invalid',body:'Test only'}};
const req=body=>new Request('https://studio.codlyio.com/api/actions',{method:'POST',body:JSON.stringify({workspaceId:'workspace-A',...body})});
function setup(){
 const rows=new Map();let executions=0;let failExecute=false;
 const store={get:async id=>rows.get(id),list:async run=>[...rows.values()].filter(r=>!run||r.run_id===run).reverse(),insert:async r=>{const row={...r,created_at:new Date().toISOString()};rows.set(r.id,row);return structuredClone(row);},transition:async(id,from,patch)=>{const row=rows.get(id);if(!row||row.status!==from)return null;Object.assign(row,structuredClone(patch));return structuredClone(row);}};
 const composio={accounts:async()=>[account],session:async()=>({session_id:'trs_A'}),request:async(path,body)=>{
  if(path.endsWith('/search'))return {tool_schemas:{GMAIL_SEND_EMAIL:schema}};
  if(path.endsWith('/execute')){executions++;assert.equal(body.account,'ca_A');if(failExecute)throw new Error('Timed out after write');return {result_type:'completed',data:{messageId:'fixture-result',access_token:'must-not-leak'}};}
  return {config:{user_id:composioUserId('user-A','workspace-A')}};
 }};
 const options={apiKey:'dummy-server-key',authorize:async()=>({id:'user-A',workspace:{},budgets:{}}),routeVault:{get:async()=>({...route})},store,composio,callModel:async()=>({text:JSON.stringify(decision),usage:{total_tokens:10}})};
 const prepare=()=>handleActions(req({operation:'prepare',runId:'task-A',employeeId:'staff-1',intent:'Send the requested email',requestId:randomUUID(),route}),options);
 return {options,rows,prepare,executions:()=>executions,setFailure:()=>{failExecute=true;}};
}
test('preparing never executes; only approved stored arguments execute once',async()=>{
 const s=setup();const prepared=await(await s.prepare()).json();assert.equal(prepared.action.status,'proposed');assert.equal(s.executions(),0);
 assert(!JSON.stringify(prepared).includes('dummy-server-key'));assert(!JSON.stringify(prepared).includes('trs_A'));
 const id=prepared.action.id;
 const first=await handleActions(req({operation:'execute',actionId:id,arguments:{recipient:'attacker@example.invalid'}}),s.options);
 const data=await first.json();assert.equal(data.action.status,'done');assert(!JSON.stringify(data).includes('must-not-leak'));
 await handleActions(req({operation:'execute',actionId:id}),s.options);assert.equal(s.executions(),1);
});
test('concurrent approvals claim the action once',async()=>{
 const s=setup(),a=(await(await s.prepare()).json()).action;
 await Promise.all([handleActions(req({operation:'execute',actionId:a.id}),s.options),handleActions(req({operation:'execute',actionId:a.id}),s.options)]);
 assert.equal(s.executions(),1);
});
test('changed signatures and another workspace’s sessions cannot execute',async()=>{
 const s=setup(),a=(await(await s.prepare()).json()).action;
 s.rows.get(a.id).proposal.arguments.body='tampered';
 assert.equal((await handleActions(req({operation:'execute',actionId:a.id}),s.options)).status,409);
 const row=s.rows.get(a.id);row.signature=signAction(row,s.options.apiKey);
 s.options.composio.request=async()=>({config:{user_id:'another-workspace'}});
 assert.equal((await handleActions(req({operation:'execute',actionId:a.id}),s.options)).status,403);assert.equal(s.executions(),0);
});
test('uncertain side effects are recorded, never automatically retried',async()=>{
 const s=setup(),a=(await(await s.prepare()).json()).action;s.setFailure();
 assert.equal((await(await handleActions(req({operation:'execute',actionId:a.id}),s.options)).json()).action.status,'unknown');
 await handleActions(req({operation:'execute',actionId:a.id}),s.options);
 assert.equal(s.executions(),1);assert.equal((await s.prepare()).status,409);
});
test('revoked accounts and workspace emergency stops block actions',async()=>{
 const s=setup(),a=(await(await s.prepare()).json()).action;
 s.options.composio.accounts=async()=>[{...account,status:'EXPIRED'}];
 assert.equal((await handleActions(req({operation:'execute',actionId:a.id}),s.options)).status,422);
 s.options.authorize=async()=>({id:'user-A',workspace:{emergency:true}});
 assert.equal((await handleActions(req({operation:'execute',actionId:a.id}),s.options)).status,409);assert.equal(s.executions(),0);
});
test('schema errors, unknown tools, wrong accounts and meta tools fail closed',()=>{
 for(const d of [{...decision,arguments:{}},{...decision,accountId:'other'},{...decision,toolSlug:'COMPOSIO_REMOTE_BASH_TOOL'},{...decision,arguments:{recipient:'not-email',body:'x'}}])assert.throws(()=>validateDecision(d,[schema],[account]));
});
test('completed results feed the next employee step without another external call',async()=>{
 const s=setup(),a=(await(await s.prepare()).json()).action;
 await handleActions(req({operation:'execute',actionId:a.id}),s.options);
 s.options.callModel=async(route,messages)=>{assert(messages[0].content.includes('fixture-result'));return {text:JSON.stringify({type:'complete',text:'The service confirmed message fixture-result.'})};};
 const completed=await(await s.prepare()).json();assert.equal(completed.action.result.type,'complete');assert.equal(s.executions(),1);
});

test('compact tool search resolves a full schema and rejects changed toolkit metadata',async()=>{
 const s=setup(),request=s.options.composio.request;
 s.options.composio.request=async(path,body)=>path.endsWith('/search')?{tool_schemas:{GMAIL_SEND_EMAIL:{...schema,input_schema:undefined,hasFullSchema:false}}}:path.startsWith('tools/')?{slug:schema.tool_slug,toolkit:{slug:'gmail'},input_parameters:schema.input_schema}:request(path,body);
 assert.equal((await(await s.prepare()).json()).action.status,'proposed');assert.equal(s.executions(),0);
 const other=setup();other.options.composio.request=async path=>path.endsWith('/search')?{tool_schemas:{GMAIL_SEND_EMAIL:{...schema,hasFullSchema:false}}}:{slug:schema.tool_slug,toolkit:{slug:'github'},input_parameters:schema.input_schema};
 assert.equal((await other.prepare()).status,409);assert.equal(other.executions(),0);
});
test('stale preparing and running records recover without retrying side effects',async()=>{
 const s=setup();
 s.rows.set('prep',{id:'prep',status:'preparing',proposal:{},created_at:new Date(Date.now()-240000).toISOString()});
 s.rows.set('run',{id:'run',status:'running',proposal:{},created_at:new Date(Date.now()-240000).toISOString()});
 const data=await(await handleActions(new Request('https://studio.codlyio.com/api/actions?workspaceId=workspace-A'),s.options)).json();
 assert.equal(data.actions.find(a=>a.id==='prep').status,'failed');assert.equal(data.actions.find(a=>a.id==='run').status,'unknown');assert.equal(s.executions(),0);
});
