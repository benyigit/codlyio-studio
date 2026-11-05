import {createHash} from 'node:crypto';
export const composioUserId=(userId,workspaceId)=>'codlyio_'+createHash('sha256').update(JSON.stringify([userId,workspaceId])).digest('hex');
export const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
export const integrationToolkits={Gmail:'gmail',GitHub:'github',Slack:'slack',Notion:'notion','Google Calendar':'googlecalendar','Google Drive':'googledrive','Google Sheets':'googlesheets','Meta Ads':'metaads',Facebook:'facebook',Instagram:'instagram',Pinterest:'pinterest',TikTok:'tiktok'};
export function createComposio({apiKey=process.env.COMPOSIO_API_KEY,fetcher=fetch}={}) {
 if(!apiKey) fail('App connections are not configured on the server yet.',503);
 async function request(path,body) {
  const r=await fetcher(new URL(path,'https://backend.composio.dev/api/v3.1/'),{method:body?'POST':'GET',headers:{'x-api-key':apiKey,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000),redirect:'error'});
  if(!r.ok) {
   const details=await r.json().catch(()=>({}));
   const slug=/^[a-zA-Z0-9_]{1,100}$/.test(details.error?.slug||'')?details.error.slug:'';
   fail(r.status===429?'Connection service rate limit reached. Try again later.':'The connection service rejected this request (HTTP '+r.status+(slug?', '+slug:'')+'). Check the server key, app configuration and permissions.',502);
  }
  return r.json();
 }
 async function accounts(userId) {
  const result=[];let cursor='';
  for(let page=0;page<10;page++) {
   const query=new URLSearchParams({user_ids:userId,limit:'100',...(cursor?{cursor}:{})});
   const data=await request('connected_accounts?'+query);
   result.push(...(data.items||[]).filter(a=>a.user_id===userId && a.experimental?.account_type!=='SHARED').map(a=>({id:a.id,toolkit:a.toolkit?.slug,status:a.status,disabled:Boolean(a.is_disabled),alias:a.alias||a.id})));
   if(!data.next_cursor)return result;
   cursor=data.next_cursor;
  }
  fail('Too many connections. Narrow this workspace’s connected accounts.',409);
 }
 async function session(userId,accounts,authConfigs={}) {
  const pins={};for(const a of accounts)(pins[a.toolkit]||=[]).push(a.id);
  return request('tool_router/session',{user_id:userId,toolkits:{enable:Object.keys(pins)},connected_accounts:pins,auth_configs:authConfigs,instant:false,manage_connections:{enable:false},workbench:{enable:false},proxy_execute:{enable:false},multi_account:{enable:true,require_explicit_selection:true}});
 }
 return {request,accounts,session};
}
export function safeLink(value) {
 const url=new URL(value);
 if(url.protocol!=='https:' || url.username || url.password || !(url.hostname==='composio.dev'||url.hostname.endsWith('.composio.dev')))fail('Unexpected authorization URL.',502);
 return url.toString();
}
