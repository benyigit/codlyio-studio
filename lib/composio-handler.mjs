import {createHash} from 'node:crypto';
import {authorize} from './runtime-handler.mjs';
const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
export function composioUserId(userId,workspaceId){return 'codlyio_'+createHash('sha256').update(JSON.stringify([userId,workspaceId])).digest('hex');}
export async function handleComposio(request,options={}) {
 try {
  if(!['GET','POST'].includes(request.method)) return json({error:'Method not allowed.'},405);
  const url=new URL(request.url);const raw=request.method==='POST'?await request.text():'';
  if(raw.length>4096)return json({error:'Request too large.'},413);
  let body;try{body=raw?JSON.parse(raw):{};}catch{return json({error:'Invalid JSON.'},400);}
  const workspaceId=body.workspaceId || url.searchParams.get('workspaceId');
  if(typeof workspaceId!=='string'||!/^workspace-[\w-]{1,120}$/.test(workspaceId))return json({error:'A workspace is required.'},400);
  const user=await (options.authorize||authorize)(request,workspaceId,false);
  const apiKey=options.apiKey || process.env.COMPOSIO_API_KEY;
  if(!apiKey)return json({error:'Composio is not configured yet. Add COMPOSIO_API_KEY on the server.',code:'COMPOSIO_NOT_CONFIGURED'},503);
  let configs;try{configs=options.configs||JSON.parse(process.env.COMPOSIO_AUTH_CONFIGS||'{}');}catch{return json({error:'Composio auth configuration is invalid.'},503);}
  const userId=composioUserId(user.id,workspaceId);
  const api=new URL('https://backend.composio.dev/api/v3.1/connected_accounts');
  const fetcher=options.fetcher||fetch;
  let init={headers:{'x-api-key':apiKey,'content-type':'application/json'},signal:AbortSignal.timeout(20000),redirect:'error'};
  if(request.method==='GET') { api.searchParams.set('user_ids',userId);api.searchParams.set('limit','100'); }
  else {
    const authConfig=configs[body.integration];
    if(typeof authConfig!=='string'||!authConfig)return json({error:'Create an auth configuration for this app in Composio and add its ID to COMPOSIO_AUTH_CONFIGS.',code:'COMPOSIO_APP_NOT_CONFIGURED'},409);
    api.pathname+='/link';
    init={...init,method:'POST',body:JSON.stringify({user_id:userId,auth_config_id:authConfig,callback_url:'https://studio.codlyio.com/?connections=updated'})};
  }
  const result=await fetcher(api,init);const data=await result.json();
  if(!result.ok)return json({error:'Composio could not complete this request. Check the server configuration or try again.'},502);
  if(request.method==='POST') {
    const link=new URL(data.redirect_url);
    if(link.protocol!=='https:'||!(link.hostname==='composio.dev'||link.hostname.endsWith('.composio.dev')))return json({error:'Composio returned an unexpected authorization URL.'},502);
    return json({redirectUrl:link.toString()});
  }
  // Never forward provider tokens, connection state, or other users' accounts.
  return json({configured:true,apps:Object.keys(configs),accounts:(data.items||[]).filter(item=>item.user_id===userId).map(item=>({id:item.id,toolkit:item.toolkit?.slug,status:item.status})),hasMore:Boolean(data.next_cursor)});
 }catch(error){return json({error:error.status?error.message:'The connection service is temporarily unavailable.'},error.status||502);}
}
