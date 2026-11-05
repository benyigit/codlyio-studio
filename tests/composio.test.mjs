import test from 'node:test';import assert from 'node:assert/strict';import {handleComposio,composioUserId} from '../lib/composio-handler.mjs';
const make=(body,method='POST')=>new Request('https://studio.codlyio.com/api/integrations?workspaceId=workspace-A',{method,...(method==='POST'?{body:JSON.stringify(body)}:{})});
const options={apiKey:'dummy-server-secret',configs:{Gmail:'ac_test'},authorize:async()=>({id:'user-A'})};
test('Composio identities are distinct per account and workspace',()=>{assert.notEqual(composioUserId('A','workspace-A'),composioUserId('A','workspace-B'));assert.notEqual(composioUserId('A','workspace-A'),composioUserId('B','workspace-A'));});
test('Composio link ignores caller-supplied user IDs and callbacks',async()=>{let sent;const response=await handleComposio(make({workspaceId:'workspace-A',integration:'Gmail',user_id:'attacker',callback_url:'https://evil.test'}),{...options,fetcher:async(url,init)=>{sent=JSON.parse(init.body);return Response.json({redirect_url:'https://connect.composio.dev/link/test'});}});assert.equal(response.status,200);assert.equal(sent.user_id,composioUserId('user-A','workspace-A'));assert.equal(sent.callback_url,'https://studio.codlyio.com/?connections=updated');assert(!(await response.text()).includes(options.apiKey));});
test('Composio list strips tokens and other users, enforces user filter',async()=>{const response=await handleComposio(make({},'GET'),{...options,fetcher:async(url)=>{assert.equal(url.searchParams.get('user_ids'),composioUserId('user-A','workspace-A'));return Response.json({items:[{id:'own',user_id:composioUserId('user-A','workspace-A'),toolkit:{slug:'gmail'},status:'ACTIVE',state:{token:'secret'}},{id:'other',user_id:'other'}]});}});const data=await response.json();assert.equal(data.accounts.length,1);assert.equal(data.accounts[0].id,'own');assert(!JSON.stringify(data).includes('secret'));});
test('Composio rejects unauthorized users before contacting provider',async()=>{const response=await handleComposio(make({workspaceId:'workspace-A',integration:'Gmail'}),{...options,authorize:async()=>{throw Object.assign(new Error('Forbidden'),{status:403});},fetcher:()=>assert.fail()});assert.equal(response.status,403);});

test('managed connections create a user-scoped session then link the requested toolkit',async()=>{
 const calls=[];
 const response=await handleComposio(make({workspaceId:'workspace-A',integration:'GitHub'}),{...options,configs:{},fetcher:async(url,init)=>{const body=JSON.parse(init.body);calls.push({path:url.pathname,body});return Response.json(url.pathname.endsWith('/link')?{redirect_url:'https://connect.composio.dev/link/fixture'}:{session_id:'trs_fixture'});}});
 assert.equal(response.status,200);assert.equal(calls.length,2);assert.equal(calls[0].body.user_id,composioUserId('user-A','workspace-A'));assert.deepEqual(calls[0].body.toolkits,{enable:['github']});assert.equal(calls[0].body.instant,false);assert.deepEqual(calls[0].body.proxy_execute,{enable:false});assert.equal(calls[1].body.toolkit,'github');
});
test('Pinterest uses Composio-managed OAuth and maps to its native toolkit',async()=>{
 const calls=[];
 const response=await handleComposio(make({workspaceId:'workspace-A',integration:'Pinterest'}),{...options,configs:{},fetcher:async(url,init)=>{calls.push({path:url.pathname,body:JSON.parse(init.body)});return Response.json(url.pathname.endsWith('/link')?{redirect_url:'https://connect.composio.dev/link/pinterest'}:{session_id:'trs_pinterest'});}});
 assert.equal(response.status,200);assert.deepEqual(calls[0].body.toolkits,{enable:['pinterest']});assert.equal(calls[1].body.toolkit,'pinterest');
});
test('TikTok requires a customer-owned auth config and uses it for its link',async()=>{
 const missing=await handleComposio(make({workspaceId:'workspace-A',integration:'TikTok'}),{...options,configs:{},fetcher:()=>assert.fail('TikTok must not attempt managed OAuth')});
 assert.equal(missing.status,409);assert.match((await missing.json()).error,/own TikTok developer app/);
 let sent;const linked=await handleComposio(make({workspaceId:'workspace-A',integration:'TikTok'}),{...options,configs:{TikTok:'ac_tiktok'},fetcher:async(url,init)=>{sent={path:url.pathname,body:JSON.parse(init.body)};return Response.json({redirect_url:'https://connect.composio.dev/link/tiktok'});}});
 assert.equal(linked.status,200);assert.equal(sent.path,'/api/v3.1/connected_accounts/link');assert.equal(sent.body.auth_config_id,'ac_tiktok');assert.equal(sent.body.user_id,composioUserId('user-A','workspace-A'));
});
test('Meta Ads requires its configured auth application; unknown integration never creates broad sessions',async()=>{
 for(const integration of ['Meta Ads','__proto__','unknown']){
 const response=await handleComposio(make({workspaceId:'workspace-A',integration}),{...options,configs:{},fetcher:()=>assert.fail('Must not create a broad session')});assert.equal(response.status,409);
 }
});
