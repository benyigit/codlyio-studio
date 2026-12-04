import test from 'node:test';
import assert from 'node:assert/strict';
import {handleComposio,composioUserId} from '../lib/composio-handler.mjs';

const workspaceId='workspace-A';
const identity=composioUserId('user-A',workspaceId);
const authConfig=(slug,id,extra={})=>({id,toolkit:{slug},type:'custom',auth_scheme:'OAUTH2',status:'ENABLED',...extra});
function fixture({pinned={},configs=[],managed=['gmail','github','metaads','pinterest','google_analytics'],custom=['tiktok','shopify'],accounts=[],authorize=async()=>({id:'user-A'}),catalogDown=false}={}) {
 const calls=[];
 async function fetcher(url,init) {
  const path=url.pathname.replace('/api/v3.1/','');
  const body=init.body ? JSON.parse(init.body) : null;
  calls.push({path,query:url.searchParams,body});
  if(path==='toolkits/multi') return catalogDown ? new Response(null,{status:503}) : Response.json({items:[
   ...managed.map(slug=>({slug,composio_managed_auth_schemes:['OAUTH2']})),
   ...custom.map(slug=>({slug,auth_schemes:['OAUTH2'],composio_managed_auth_schemes:[]}))
  ]});
  if(path==='auth_configs') return Response.json({items:configs});
  if(path==='connected_accounts') return Response.json({items:accounts});
  if(path==='tool_router/session') return Response.json({session_id:'trs_fixture'});
  if(path.endsWith('/link')) return Response.json({redirect_url:'https://connect.composio.dev/link/example'});
  assert.fail('Unexpected upstream request');
 }
 const request=(body,method='POST')=>new Request('https://studio.codlyio.com/api/integrations?workspaceId=workspace-A',{method,...(method==='GET'?{}:{body:JSON.stringify({workspaceId,...body})})});
 return {calls,
  get:()=>handleComposio(request({},'GET'),{apiKey:'fixture',configs:pinned,authorize,fetcher}),
  post:body=>handleComposio(request(body),{apiKey:'fixture',configs:pinned,authorize,fetcher})
 };
}

test('Composio identities are distinct per account and workspace',()=>{
 assert.notEqual(composioUserId('A','workspace-A'),composioUserId('A','workspace-B'));
 assert.notEqual(composioUserId('A','workspace-A'),composioUserId('B','workspace-A'));
});

test('catalog and account reads expose only connection readiness and current-user summaries',async()=>{
 const f=fixture({configs:[authConfig('tiktok','ac_private')],accounts:[
  {id:'own',user_id:identity,toolkit:{slug:'gmail'},status:'ACTIVE',state:{token:'secret'}},
  {id:'other',user_id:'other'},{id:'shared',user_id:identity,experimental:{account_type:'SHARED'}}
 ]});
 const data=await(await f.get()).json();
 assert.deepEqual(data.accounts.map(a=>a.id),['own']);
 assert.equal(f.calls.find(call=>call.path==='connected_accounts').query.get('user_ids'),identity);
 assert.equal(data.availability['Meta Ads'],'ready');
 assert.equal(data.availability.TikTok,'ready');
 assert.equal(data.availability.Shopify,'setup');
 assert.equal(data.availability.Bluesky,'unavailable');
 assert.equal(data.availability.Tumblr,'unavailable');
 assert.doesNotMatch(JSON.stringify(data),/ac_private|secret/);
 assert.ok(f.calls.every(call=>!call.path.includes('link')&&!call.path.includes('session')));
});

test('managed toolkits connect using the catalog slug and authorized user and workspace',async()=>{
 for(const [name,slug] of [['GitHub','github'],['Meta Ads','metaads'],['Pinterest','pinterest'],['Google Analytics','google_analytics']]){
  const f=fixture();
  const response=await f.post({integration:name,user_id:'other',callback_url:'https://elsewhere.invalid/'});
  assert.equal(response.status,200);
  const session=f.calls.find(call=>call.path==='tool_router/session').body;
  assert.deepEqual(session.toolkits.enable,[slug]);
  assert.equal(session.user_id,identity);
  assert.equal(session.instant,false);
  assert.equal(session.proxy_execute.enable,false);
  assert.deepEqual(f.calls.at(-1).body,{toolkit:slug,callback_url:'https://studio.codlyio.com/?connections=updated&workspace=workspace-A'});
 }
});

test('custom OAuth uses the exact app pin or a single enabled project OAuth config',async()=>{
 for(const pinned of [{},{TikTok:'ac_selected'}]){
  const configs=[authConfig('tiktok','ac_selected'),authConfig('tiktok','ac_disabled',{status:'DISABLED'}),authConfig('tumblr','token',{auth_scheme:'API_KEY'})];
  if(pinned.TikTok) configs.push(authConfig('tiktok','ac_other'));
  const f=fixture({configs,pinned});
  const response=await f.post({integration:'TikTok'});
  assert.equal(response.status,200);
  assert.equal(f.calls.at(-1).path,'connected_accounts/link');
  assert.equal(f.calls.at(-1).body.auth_config_id,'ac_selected');
  assert.equal(f.calls.at(-1).body.user_id,identity);
 }
});

test('unconfigured custom OAuth and a stale pin cannot create a link or fall back to collecting keys',async()=>{
 for(const opts of [{}, {configs:[authConfig('tiktok','a'),authConfig('tiktok','b')]},{configs:[authConfig('tiktok','key',{auth_scheme:'API_KEY'})]},{pinned:{TikTok:'wrong_app'},configs:[authConfig('gmail','wrong_app')]}]){
  const f=fixture(opts);
  assert.equal((await f.post({integration:'TikTok'})).status,409);
  assert.ok(f.calls.every(call=>!call.path.includes('link')&&!call.path.includes('session')));
 }
 const bad=fixture();assert.equal((await bad.post({integration:'__proto__'})).status,400);assert.equal(bad.calls.length,0);
});

test('unknown catalog health retains connections and never advertises a new link',async()=>{
 const f=fixture({catalogDown:true,accounts:[{id:'own',user_id:identity,toolkit:{slug:'gmail'}}]});
 const data=await(await f.get()).json();
 assert.equal(data.accounts.length,1);
 assert.equal(data.availability.Gmail,'unknown');
 assert.equal((await f.post({integration:'Gmail'})).status,502);
 assert.ok(f.calls.every(call=>!call.path.endsWith('/link')));
});

test('unauthorized users cannot read catalog or create connections',async()=>{
 const f=fixture({authorize:async()=>{throw Object.assign(new Error('Forbidden'),{status:403});}});
 assert.equal((await f.get()).status,403);assert.equal((await f.post({integration:'Gmail'})).status,403);assert.equal(f.calls.length,0);
});

test('an OAuth config that still asks customers for a secret is not offered as a one-click connection',async()=>{
 const custom=authConfig('tiktok','ac_requires_user_key',{expected_input_fields:[{required:true,user_visible:true,is_secret:true}]});
 const f=fixture({configs:[custom],pinned:{TikTok:custom.id}});
 assert.equal((await (await f.get()).json()).availability.TikTok,'setup');
 assert.equal((await f.post({integration:'TikTok'})).status,409);
});
