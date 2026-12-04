import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {handleRuntime} from '../lib/runtime-handler.mjs';

const owner='11111111-1111-4111-8111-111111111111';
const member='22222222-2222-4222-8222-222222222222';
const other='33333333-3333-4333-8333-333333333333';
const workspace='workspace-vault';
const encryptedEnv={CODLY_SUPABASE_URL:'https://fixture.supabase.test',CODLY_SUPABASE_PUBLISHABLE_KEY:'fixture-publishable',CODLY_MODEL_KEY_ENCRYPTION_KEY:'d'.repeat(64),CRON_SECRET:'fixture-cron'};

test('JWT-scoped routes isolate members, protect keys, and work in Studio without a service-role key',async()=>{
  const db=new PGlite();
  const rpcCalls=[];
  const rpcClient={async rpc(name,args) {
    rpcCalls.push({name,args});
    const params=Object.keys(args).map((key,i)=>key+' => $'+(i+1)).join(',');
    try {
      const result=await db.query('select * from public.'+name+'('+params+')',Object.values(args));
      return {data:result.rows,error:null};
    } catch(error) { return {data:null,error}; }
  }};
  async function request(path,method,actor,body) {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[actor]);
    const req=new Request('https://studio.test/api/'+path+'?workspaceId='+workspace,{
      method,body:body && JSON.stringify({...body,workspaceId:workspace})
    });
    const options={
      env:encryptedEnv,
      authorize:async()=>({id:actor,workspaceRole:actor===owner?'owner':'member',db:rpcClient}),
      callModel:async route=>{
        assert.equal(route.apiKey,'fixture-user-key');
        assert.equal(route.baseUrl,'https://api.anthropic.com/v1');
        return {text:'fixture reply'};
      }
    };
    return handleRuntime(req,options);
  }
  try {
    await db.exec(`
      create schema auth; create schema private;
      create role anon; create role authenticated; create role service_role;
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create table auth.users(id uuid primary key);
      create table public.workspaces(id text primary key);
      create table public.workspace_members(workspace_id text, user_id uuid, role text);
    `);
    for(const migration of ['20261105223909_encrypted_employee_model_routes','20261204015950_authenticated_employee_model_routes']) {
      await db.exec(await readFile(new URL('../supabase/migrations/'+migration+'.sql',import.meta.url),'utf8'));
    }
    await db.query('insert into auth.users values ($1),($2),($3)',[owner,member,other]);
    await db.query('insert into public.workspaces values ($1)',[workspace]);
    await db.query("insert into public.workspace_members values ($1,$2,'owner'),($1,$3,'member')",[workspace,owner,member]);
    await db.exec('set role authenticated');
    const route={employeeId:'staff-2',provider:'Anthropic',model:'fixture',baseUrl:'https://api.anthropic.com/v1',apiKey:'fixture-user-key'};
    assert.equal((await request('routes','POST',owner,route)).status,200);
    const save=rpcCalls.at(-1);
    assert.equal(save.name,'save_my_employee_model_route');
    assert.ok(!('actor_user_id' in save.args));
    assert.ok(!JSON.stringify(save).includes(route.apiKey));
    assert.match(save.args.target_encrypted_api_key,/^v1:/);
    assert.equal((await request('routes','POST',owner,{...route,model:'updated',apiKey:''})).status,200);
    const list=await request('routes','GET',member);
    assert.deepEqual((await list.json()).routes,[{employeeId:'staff-2',provider:'Anthropic',model:'updated',baseUrl:route.baseUrl,keyConfigured:true}]);
    const message={employeeId:route.employeeId,messages:[{role:'user',content:'Hello'}]};
    assert.equal((await (await request('chat','POST',member,message)).json()).text,'fixture reply');
    assert.equal((await request('chat','POST',other,message)).status,403);
    assert.equal((await request('routes','GET',other)).status,403);

    // Call SQL directly as an authenticated member to exercise the actual grants and role checks.
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[member]);
    await assert.rejects(db.query('select public.clear_my_employee_model_route_key($1,$2)',[workspace,route.employeeId]),/manager access required/i);
    await assert.rejects(db.query('select public.save_my_employee_model_route($1,$2,$3,$4,$5,$6)',Object.values(save.args)),/manager access required/i);
    await assert.rejects(db.query('select * from public.get_employee_model_route($1,$2,$3)',[workspace,route.employeeId,owner]),/permission denied/i);
    await assert.rejects(db.exec('select * from private.employee_model_routes'),/permission denied/i);
    assert.equal((await request('routes','DELETE',owner,{employeeId:route.employeeId})).status,200);
    assert.equal((await request('chat','POST',member,message)).status,409);
    await db.exec('set role anon');
    await assert.rejects(db.query('select * from public.list_my_employee_model_routes($1)',[workspace]),/permission denied/i);
  } finally { await db.close(); }
});

test('cloud health reports interactive and unattended capabilities separately',async()=>{
  const read=async env=>(await handleRuntime(new Request('https://studio.test/api/health'),{env})).json();
  const foreground=await read(encryptedEnv);
  assert.equal(foreground.modelRouteVaultReady,true);
  assert.equal(foreground.backgroundRuns,false);
  const worker=await read({...encryptedEnv,CODLY_SUPABASE_SECRET_KEY:'fixture-service-key'});
  assert.equal(worker.backgroundRuns,true);
  assert.equal((await read({...encryptedEnv,CODLY_MODEL_KEY_ENCRYPTION_KEY:''})).modelRouteVaultReady,false);
});
