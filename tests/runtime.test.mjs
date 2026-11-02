import test from 'node:test';
import assert from 'node:assert/strict';
import { createRuntimeClient } from '../runtime-client.js';
import { handleRuntime, validateRoute } from '../lib/runtime-handler.mjs';
const route={employeeId:'staff-0',provider:'OpenAI-compatible',model:'test-model',baseUrl:'https://api.openai.com/v1',apiKey:'dummy-A'};
const auth=async()=>({id:'user-A'});
const req=(operation,body,method='POST')=>new Request('https://studio.codlyio.com/api/'+operation,{method,headers:{'content-type':'application/json'},...(method==='POST'?{body:JSON.stringify(body)}:{})});
test('cloud runtime verifies authorization before processing a model',async()=>{
 let calls=0;
 const r=await handleRuntime(req('chat',{workspaceId:'workspace-A',employeeId:'staff-0',route,messages:[{role:'user',content:'Hello'}]}),{authorize:async()=>{throw Object.assign(new Error('Denied'),{status:401});},callModel:async()=>{calls++;}});
 assert.equal(r.status,401);assert.equal(calls,0);
});
test('cloud runtime rejects local and attacker endpoints and credential URLs',()=>{
 for(const baseUrl of ['http://127.0.0.1:1234/v1','https://evil.example/v1','https://api.openai.com.evil.example/v1','https://user:password@api.openai.com/v1','https://api.openai.com:444/v1']) assert.throws(()=>validateRoute({...route,baseUrl}));
 assert.equal(validateRoute(route).baseUrl,route.baseUrl);
});
test('valid authenticated chat reaches provider; credentials never returned',async()=>{
 const r=await handleRuntime(req('chat',{workspaceId:'workspace-A',employeeId:'staff-0',route,messages:[{role:'user',content:'Hello'}]}),{authorize:auth,callModel:async(r,m)=>{assert.equal(r.apiKey,'dummy-A');assert.equal(m[0].content,'Hello');return {text:'Done',usage:{total_tokens:4}};}});
 assert.equal(r.status,200);assert.deepEqual((await r.json()).usage,{total_tokens:4});
 const saved=await handleRuntime(req('routes',{...route,workspaceId:'workspace-A'}),{authorize:auth});assert(!(await saved.text()).includes('dummy-A'));
});
test('monetary ceilings block unpriced calls on the server',async()=>{
 const r=await handleRuntime(req('chat',{workspaceId:'workspace-A',employeeId:'staff-0',route,messages:[{role:'user',content:'Hello'}]}),{authorize:async()=>({id:'A',budgets:{daily:0}}),callModel:()=>assert.fail('must not call provider')});assert.equal(r.status,409);
});
test('invalid body, workspace, method and mismatched employee rejected',async()=>{
 for(const body of [{}, {workspaceId:'../bad'}, {workspaceId:'workspace-A',employeeId:'staff-1',route,messages:[]},{workspaceId:'workspace-A',employeeId:'staff-0',route,messages:[{role:'tool',content:'bad'}]}]) {
  const r=await handleRuntime(req('chat',body),{authorize:auth,callModel:()=>assert.fail()});assert.equal(r.status,400);
 }
 assert.equal((await handleRuntime(req('chat',{},'GET'),{authorize:auth})).status,405);
});
test('client isolates keys by account and workspace, and clears them on signout',async()=>{
 let context={userId:'A',workspaceId:'workspace-A'};const seen=[];
 const client=createRuntimeClient({getContext:()=>context,getToken:async()=> 'dummy-token',fetcher:async(url,init)=>{
  const body=JSON.parse(init.body||'{}');seen.push(body);
  if(url.startsWith('/api/routes')) return Response.json(init.method==='GET'?{routes:[]}:{route:{...route,apiKey:undefined,keyConfigured:Boolean(body.apiKey)}});
  return Response.json({text:'ok'});
 }});
 await client.request('/api/routes',route);
 context={...context,workspaceId:'workspace-B'};
 assert.deepEqual((await client.request('/api/routes')).routes,[]);
 await assert.rejects(client.request('/api/chat',{employeeId:'staff-0',messages:[]}),/Configure/);
 await client.request('/api/routes',{...route,apiKey:''});assert.equal(seen.at(-1).apiKey,'');
 context={userId:'A',workspaceId:'workspace-A'};
 await client.request('/api/chat',{employeeId:'staff-0',messages:[]});assert.equal(seen.at(-1).route.apiKey,'dummy-A');
 context={userId:'B',workspaceId:'workspace-A'};assert.deepEqual((await client.request('/api/routes')).routes,[]);
 client.clear();context={userId:'A',workspaceId:'workspace-A'};assert.deepEqual((await client.request('/api/routes')).routes,[]);
});
test('a stale response cannot restore routes after workspace changes',async()=>{
 let context={userId:'A',workspaceId:'workspace-A'};let finish;
 const client=createRuntimeClient({getContext:()=>context,getToken:async()=>'',fetcher:()=>new Promise(resolve=>{finish=resolve;})});
 const save=client.request('/api/routes',route);await new Promise(resolve=>setImmediate(resolve));
 context={...context,workspaceId:'workspace-B'};finish(Response.json({route:{...route,apiKey:undefined}}));await assert.rejects(save,/Workspace changed/);
});
