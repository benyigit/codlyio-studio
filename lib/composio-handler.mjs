import {authorize} from './runtime-handler.mjs';
import {createComposio,composioUserId,integrationToolkits,safeLink,fail} from './composio-service.mjs';
export {composioUserId};
const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
export async function handleComposio(request,options={}) {
 try {
  if(!['GET','POST'].includes(request.method))return json({error:'Method not allowed.'},405);
  const url=new URL(request.url),raw=request.method==='POST'?await request.text():'';
  if(raw.length>4096)fail('Request too large.',413);
  let body;try{body=raw?JSON.parse(raw):{};}catch{fail('Invalid JSON.');}
  const workspaceId=body?.workspaceId||url.searchParams.get('workspaceId');
  if(typeof workspaceId!=='string'||!/^workspace-[\w-]{1,120}$/.test(workspaceId))fail('A workspace is required.');
  const user=await (options.authorize||authorize)(request,workspaceId,false);
  const api=createComposio(options),userId=composioUserId(user.id,user.integrationScopeId||workspaceId);
  if(request.method==='GET')return json({configured:true,accounts:await api.accounts(userId),hasMore:false});
  let configs;try{configs=options.configs||JSON.parse(process.env.COMPOSIO_AUTH_CONFIGS||'{}');}catch{fail('The app connection configuration is invalid.',503);}
  const authConfig=Object.hasOwn(configs,body.integration||'')?configs[body.integration]:null;
  const callback_url='https://studio.codlyio.com/?connections=updated';
  if(body.integration==='TikTok'&&!(typeof authConfig==='string'&&authConfig))fail('TikTok is supported, but it requires your own TikTok developer app and a TikTok auth config in COMPOSIO_AUTH_CONFIGS. Composio-managed OAuth is not available for this toolkit.',409);
  let link;
  if(typeof authConfig==='string'&&authConfig)link=await api.request('connected_accounts/link',{user_id:userId,auth_config_id:authConfig,callback_url});
  else {
   const toolkit=Object.hasOwn(integrationToolkits,body.integration||'')?integrationToolkits[body.integration]:null;
   if(!toolkit||toolkit==='metaads')fail('This app is not available to connect yet. Its server configuration is missing.',409);
   const session=await api.request('tool_router/session',{user_id:userId,toolkits:{enable:[toolkit]},instant:false,workbench:{enable:false},proxy_execute:{enable:false}});
   link=await api.request('tool_router/session/'+encodeURIComponent(session.session_id)+'/link',{toolkit,callback_url});
  }
  return json({redirectUrl:safeLink(link.redirect_url)});
 }catch(error){return json({error:error.status?error.message:'The connection service is temporarily unavailable.'},error.status||502);}
}
