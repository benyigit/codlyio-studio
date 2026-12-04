import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {budgetedModelCall,checkExternalBudget} from '../lib/model-budget.mjs';
import {handleRuntime} from '../lib/runtime-handler.mjs';
import {handleActions} from '../lib/actions-handler.mjs';
import {createRunWorker} from '../lib/run-worker.mjs';

const actor='11111111-1111-4111-8111-111111111111', other='22222222-2222-4222-8222-222222222222';
const lease='33333333-3333-4333-8333-333333333333', workspaceId='workspace-budget';
const env={CODLY_BUDGET_RPC_SECRET:'fixture-budget-proof'};
const route={employeeId:'staff-0',provider:'OpenAI-compatible',model:'gpt-5.4-mini',baseUrl:'https://api.openai.com/v1',apiKey:'fixture'};
const messages=[{role:'user',content:'Write a short introduction'}];

test('database limits are workspace-wide, atomic, role- and live-lease-scoped and use UTC day/week windows',async()=>{
  const db=new PGlite();
  async function rpc(name,args) {
    const sql=Object.keys(args).map((key,i)=>key+' => $'+(i+1)).join(',');
    return (await db.query('select public.'+name+'('+sql+') as value',Object.values(args))).rows[0].value;
  }
  const scope={target_workspace_id:workspaceId,server_proof:env.CODLY_BUDGET_RPC_SECRET};
  const quote={...scope,input_micros:400,output_nanos:5000,requested_tokens:200};
  const reserve=(args=quote)=>rpc('reserve_workspace_model_budget',args);
  const getUsage=()=>rpc('workspace_model_budget_usage',{target_workspace_id:workspaceId,lookback_days:30});
  const assume=async(who,role='authenticated')=>{
    await db.exec('reset role; set role '+role);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[who]);
  };
  try {
    await db.exec(`
      create schema auth; create schema private;
      create role anon; create role authenticated; create role service_role;
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create table public.workspaces(id text primary key);
      create table public.workspace_members(workspace_id text,user_id uuid);
      create table public.workspace_snapshots(workspace_id text primary key,data jsonb);
      create table public.workspace_background_jobs(workspace_id text,run_id text,created_by uuid,status text,lease_token uuid,lease_expires_at timestamptz);
    `);
    await db.exec(await readFile(new URL('../supabase/migrations/20261204023220_workspace_model_budgets.sql',import.meta.url),'utf8'));
    await db.query("insert into private.model_budget_runtime values(true,encode(sha256(convert_to($1,'UTF8')),'hex'))",[scope.server_proof]);
    await db.query('insert into public.workspaces values($1)',[workspaceId]);
    await db.query('insert into public.workspace_members values($1,$2)',[workspaceId,actor]);
    await db.query('insert into public.workspace_snapshots values($1,$2)',[workspaceId,JSON.stringify({settings:{budgets:{daily:.002,weekly:.0028,action:.001}}})]);
    await db.query("insert into public.workspace_background_jobs values($1,'job',$2,'running',$3,now()+interval '2 minutes')",[workspaceId,actor,lease]);
    await assume(actor);
    assert.equal((await reserve(scope)).mode,'quote');
    await assert.rejects(reserve({...quote,server_proof:'wrong'}),/Runtime authorization/);
    await assert.rejects(db.exec('select * from private.workspace_model_charges'),/permission denied/);
    const first=await reserve(),second=await reserve();
    assert.equal(first.maxOutputTokens,120);
    assert.equal(first.reservedMicros,1000);
    assert.equal(second.reservedMicros,1000);
    assert.equal((await reserve()).mode,'denied');
    const settleArgs={...scope,reservation_id:first.id,used_micros:100};
    assert.equal(await rpc('settle_workspace_model_budget',settleArgs),true);
    assert.equal(await rpc('settle_workspace_model_budget',{...settleArgs,used_micros:0}),false);
    assert.deepEqual(await getUsage(),{calls:2,currency:'USD',settledMicros:100,reservedMicros:1000});
    await assume(other);
    await assert.rejects(reserve(),/membership/);
    await assert.rejects(getUsage(),/membership/);
    await assume('','anon');
    await assert.rejects(reserve(),/membership/);
    const worker={...quote,target_run_id:'job',worker_actor:actor,worker_lease:lease};
    await assert.rejects(reserve({...worker,worker_actor:other}),/membership/);
    const background=await reserve(worker);
    assert.equal(background.reservedMicros,900);
    assert.equal(await rpc('settle_workspace_model_budget',{...scope,target_run_id:'job',worker_actor:actor,worker_lease:lease,reservation_id:background.id,used_micros:800}),true);
    await assert.rejects(getUsage(),/permission denied/);
    await db.exec("reset role; update public.workspace_background_jobs set lease_expires_at=now()-interval '1 second'");
    await assume('','anon');
    await assert.rejects(reserve(worker),/membership/);
    await db.exec('reset role');
    // A booking at the start of this UTC week counts toward the weekly cap.
    await db.query("update private.workspace_model_charges set created_at=date_trunc('week',now() at time zone 'UTC') at time zone 'UTC' where id=$1",[second.id]);
    await db.query('update public.workspace_snapshots set data=$1',[JSON.stringify({settings:{budgets:{weekly:.0028}}})]);
    await assume(actor);
    assert.equal((await reserve()).reservedMicros,900);
    assert.equal((await reserve()).mode,'denied');
    await db.exec("reset role; update private.workspace_model_charges set created_at=now()-interval '9 days'");
    await assume(actor);
    assert.equal((await reserve()).reservedMicros,1400);
  } finally {await db.close();}
});

function fixture({mode='quote',valid=true}={}) {
  const calls=[], requests=[];
  const db={rpc:async(name,args)=>{
    calls.push({name,args});
    if(name.startsWith('settle')) return {data:true};
    return {data:args.input_micros===undefined?{mode}:{mode:'reserved',id:lease,maxOutputTokens:25,reservedMicros:200}};
  }};
  const fetcher=async(url,init)=>{
    const body=JSON.parse(init.body);
    requests.push({url,body});
    assert.match(url,/^https:\/\/api.openai.com\/v1\/responses/);
    if(url.endsWith('/input_tokens'))return Response.json({input_tokens:100});
    assert.equal(body.model,'gpt-5.4-mini-2026-03-17');
    assert.equal(body.max_output_tokens,25);
    assert.equal(body.service_tier,'default');
    return Response.json({model:body.model,service_tier:'default',output:[{content:[{type:'output_text',text:'Hello'}]}],usage:valid?{input_tokens:100,input_tokens_details:{cached_tokens:20},output_tokens:10}:null});
  };
  return {calls,requests,db,fetcher};
}

test('direct chat reserves before inference, sends the exact pinned tier and settles only provider-reported usage',async()=>{
  for (const valid of [true,false]) {
    const f=fixture({valid});
    const req=new Request('https://studio.test/api/chat',{method:'POST',body:JSON.stringify({workspaceId,employeeId:'staff-0',messages})});
    const res=await handleRuntime(req,{env,authorize:async()=>({id:actor,db:f.db}),routeVault:{get:async()=>route},fetcher:f.fetcher});
    assert.equal(res.status,200);
    assert.equal((await res.json()).text,'Hello');
    assert.equal(f.calls[1].args.input_micros,75);
    assert.deepEqual(f.requests[0].body.input,f.requests[1].body.input);
    assert.equal(f.calls.some(c=>c.name==='settle_workspace_model_budget'),valid);
    if(valid) assert.equal(f.calls[2].args.used_micros,107);
  }
});

test('cloud ceilings block unknown cloud and remote pseudo-local endpoints, allow true device inference and block external actions',async()=>{
  const f=fixture(),context={db:f.db,workspaceId};
  for(const override of [{provider:'Anthropic'},{baseUrl:'https://elsewhere.test'},{model:'custom'},{provider:'Ollama',baseUrl:'http://server.local/v1'}]){
    await assert.rejects(budgetedModelCall(context,{...route,...override},messages,{env,fetcher:f.fetcher,local:true}),/no verified ceiling/);
  }
  assert.equal(f.requests.length,0);
  const local=await budgetedModelCall(context,{...route,provider:'Ollama',baseUrl:'http://127.0.0.1:11434/v1'},messages,{env,local:true,call:async()=>({text:'local'})});
  assert.equal(local.text,'local');
  await assert.rejects(checkExternalBudget(context,{env}),/Connected-app execution/);
  const req=new Request('https://studio.test/api/actions',{method:'POST',body:JSON.stringify({workspaceId,operation:'execute',actionId:'fixture'})});
  const res=await handleActions(req,{env,authorize:async()=>({id:actor,db:f.db}),store:{},composio:{request:()=>assert.fail('no tool dispatch')}});
  assert.equal(res.status,409);
});

test('worker uses the claimed actor and lease for employee generation and manager review',async()=>{
  for(const reviewed of [false,true]){
    const f=fixture(),events=[];
    const db={from(){throw new Error('unexpected read')},async rpc(name,args){
      if(name==='save_studio_job_step'){events.push(args.event_type_value);return {data:true};}
      return f.db.rpc(name,args);
    }};
    const person={id:'staff-0',name:'Ada',role:'Manager'};
    const task={id:'t',title:'Draft instructions',status:reviewed?'Done':'Planned',assigneeId:person.id};
    const job={workspace_id:workspaceId,run_id:'run',actor_user_id:actor,lease_token:lease,run_state:{id:'run',title:'Draft instructions',tasks:[task]}};
    const result=await createRunWorker({client:db,routeVault:{get:async()=>route},env,budgetFetcher:f.fetcher}).runOne({job,snapshot:{employees:[person]}});
    assert.equal(result.worked,true);
    assert.equal(events.at(-1),reviewed?'run.finished':'task.completed');
    for(const {args} of f.calls) assert.deepEqual([args.target_workspace_id,args.worker_actor,args.target_run_id,args.worker_lease],[workspaceId,actor,'run',lease]);
  }
});
