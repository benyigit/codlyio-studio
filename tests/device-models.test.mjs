import test from 'node:test';
import assert from 'node:assert/strict';
import {createRuntimeClient} from '../runtime-client.js';
import {deviceBaseUrl} from '../device-model-client.js';

const lm = {employeeId:'staff-0', provider:'LM Studio', model:'local-chat'};
const ollama = {employeeId:'staff-1', provider:'Ollama', model:'llama:latest'};
const messages = [{role:'user', content:'Hello'}];

function setup() {
  let ctx = {userId:'A',workspaceId:'workspace-A'};
  const reads = [], usage = [], local = new Map();
  const storage = {getItem:k=>local.get(k), setItem:(k,v)=>local.set(k,v)};
  const options = {getContext:()=>ctx, getToken:async()=>'studio-session', storage, onUsage:r=>usage.push(r), fetcher:async(url,init)=>{
    const body = init.body ? JSON.parse(init.body) : null;
    reads.push({url,init,body});
    if (url.startsWith('/api/routes')) return Response.json({routes:[],route:body || null});
    if (url === '/api/health') return Response.json({mode:'cloud'});
    assert.equal(init.credentials,'omit');
    assert.equal(init.redirect,'error');
    assert.notEqual(init.headers.authorization,'Bearer studio-session');
    if (url.endsWith('/models')) return Response.json({data:[{id: lm.model},{id:ollama.model}]});
    assert(url.endsWith('/v1/chat/completions'));
    return Response.json({choices:[{message:{content:'Local answer'}}],usage:{total_tokens:4}});
  }};
  return {options, reads, usage, local, change:next=>ctx=next};
}

test('hosted local model listing, save, restore and chat remain on loopback and isolate user/workspace',async()=>{
  const s=setup(), client=createRuntimeClient(s.options);
  for(const form of [lm,ollama]){
    assert((await client.request('/api/local-models',form)).models.includes(form.model));
    const saved=await client.request('/api/routes',form);assert(saved.route.deviceLocal);
    const reply=await client.request('/api/chat',{employeeId:form.employeeId,messages});
    assert.equal(reply.text,'Local answer');
  }
  const restored=createRuntimeClient(s.options);
  assert.equal((await restored.request('/api/routes')).routes.length,2);
  assert.equal((await restored.request('/api/chat',{employeeId:ollama.employeeId,messages})).provider,'Ollama');
  assert.equal(s.reads.at(-1).url,'http://127.0.0.1:11434/v1/chat/completions');
  assert.equal(s.usage.length,3);
  s.change({userId:'B',workspaceId:'workspace-A'});
  assert.deepEqual((await restored.request('/api/routes')).routes,[]);
  s.change({userId:'A',workspaceId:'workspace-B'});
  assert.deepEqual((await restored.request('/api/routes')).routes,[]);
});

test('optional device key is session-only; keyless metadata survives reload and no stale cloud route is used',async()=>{
  const s=setup(), c=createRuntimeClient(s.options);
  await c.request('/api/routes',{...lm,apiKey:'local-test-token'});
  assert.equal(s.reads.at(-1).init.headers.authorization,'Bearer local-test-token');
  assert(![...s.local.values()].join('').includes('local-test-token'));
  await assert.rejects(createRuntimeClient(s.options).request('/api/chat',{employeeId:lm.employeeId,messages}),/token again/);
  const cleared=await c.request('/api/routes',{employeeId:lm.employeeId,clearKey:true});
  assert.equal(cleared.route.keyConfigured,false);assert(cleared.route.requiresKey);
  await c.request('/api/routes',{...lm,apiKey:'new-test-token'});
  await c.request('/api/routes',{...lm,provider:'Anthropic',baseUrl:'https://api.anthropic.com',apiKey:'cloud-test-token'});
  assert(!(await c.request('/api/routes')).routes.some(r=>r.deviceLocal));
  s.change({userId:'B',workspaceId:'workspace-B'});
  const remote=createRuntimeClient({...s.options,getEmployeeRoute:()=>lm});
  const previous=s.reads.length;
  await assert.rejects(remote.request('/api/chat',{employeeId:lm.employeeId,messages}),/on this device/);
  assert.equal(s.reads.length,previous);
});

test('device validation addresses only loopback v1 endpoints and rejects a missing model',async()=>{
  for(const bad of ['http://192.168.1.3:1234','https://example.com','http://localhost/api','http://alice@localhost:1234','http://localhost:1234/?token=abc']){
    assert.throws(()=>deviceBaseUrl('LM Studio',bad));
  }
  assert.equal(deviceBaseUrl('LM Studio','http://[::1]:9000/v1/'),'http://[::1]:9000/v1');
  assert.equal(deviceBaseUrl('LM Studio','http://192.168.1.3:1234',true),'http://192.168.1.3:1234/v1');
  assert.throws(()=>deviceBaseUrl('LM Studio','http://token@192.168.1.3',true));
  const s=setup(),c=createRuntimeClient(s.options);
  await assert.rejects(c.request('/api/routes',{...lm,model:'absent'}),/did not list/);
  assert.deepEqual((await c.request('/api/routes')).routes,[]);
});

test('local Studio uses its same-origin proxy so a loopback provider does not need browser CORS',async()=>{
  const calls=[];
  const client=createRuntimeClient({getContext:()=>({userId:'local',workspaceId:'workspace-local'}),storage:null,getToken:async()=>'',fetcher:async(url,init)=>{
    calls.push(url);
    if(url==='/api/health')return Response.json({mode:'local'});
    if(url==='/api/local-models')return Response.json({models:[lm.model]});
    assert.equal(JSON.parse(init.body).route.provider,'LM Studio');
    return Response.json({text:'ok',provider:'LM Studio'});
  }});
  await client.request('/api/health');
  await client.request('/api/routes',{...lm,baseUrl:'http://192.168.1.3:1234/v1'});
  await client.request('/api/chat',{employeeId:lm.employeeId,messages});
  assert.deepEqual(calls,['/api/health','/api/local-models','/api/chat']);
});

test('discovering another provider leaves the selected device route intact',async()=>{
  const s=setup(),c=createRuntimeClient(s.options);
  await c.request('/api/routes',lm);
  await c.request('/api/routes',{employeeId:lm.employeeId,provider:'Anthropic',operation:'listModels',apiKey:'draft-key'});
  const reply=await c.request('/api/chat',{employeeId:lm.employeeId,messages});
  assert.equal(reply.provider,'LM Studio');
});
