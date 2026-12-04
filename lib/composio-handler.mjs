import {authorize} from './runtime-handler.mjs';
import {createComposio,composioUserId,safeLink,fail} from './composio-service.mjs';
import {connectionCatalog,integrationToolkits} from './composio-catalog.mjs';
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
  const apiKey=options.apiKey??process.env.COMPOSIO_API_KEY;
  if(!apiKey && request.method==='GET') return json({configured:false,accounts:[],availability:{},hasMore:false});
  const api=createComposio({...options,apiKey}),userId=composioUserId(user.id,user.integrationScopeId||workspaceId);
  let configs;try{configs=options.configs||JSON.parse(process.env.COMPOSIO_AUTH_CONFIGS||'{}');}catch{fail('The app connection configuration is invalid.',503);}
  if(!configs || typeof configs!=='object' || Array.isArray(configs))fail('The app connection configuration is invalid.',503);
  if(request.method==='POST' && !Object.hasOwn(integrationToolkits,body.integration||''))fail('Unknown application.',400);
  const catalog=connectionCatalog(api,configs,apiKey,!options.fetcher);
  if(request.method==='GET'){
   const [accounts,routes]=await Promise.all([api.accounts(userId),catalog.catch(()=>null)]);
   const availability=Object.fromEntries(Object.keys(integrationToolkits).map(name=>[name,routes?.[name]?.status || 'unknown']));
   return json({configured:true,accounts,availability,hasMore:false});
  }
  const route=(await catalog)[body.integration];
  if(route.status==='unknown')fail('App availability could not be checked. Refresh the connections and try again.',503);
  if(route.status!=='ready')fail('The Studio operator must configure OAuth before this app can be connected.',409);
  const callback=new URL('https://studio.codlyio.com/');
  callback.searchParams.set('connections','updated');
  callback.searchParams.set('workspace',workspaceId);
  const callback_url=callback.toString();
  let link;
  if(route.id)link=await api.request('connected_accounts/link',{user_id:userId,auth_config_id:route.id,callback_url});
  else {
   const session=await api.request('tool_router/session',{user_id:userId,toolkits:{enable:[route.slug]},instant:false,workbench:{enable:false},proxy_execute:{enable:false}});
   link=await api.request('tool_router/session/'+encodeURIComponent(session.session_id)+'/link',{toolkit:route.slug,callback_url});
  }
  return json({redirectUrl:safeLink(link.redirect_url)});
 }catch(error){return json({error:error.status?error.message:'The connection service is temporarily unavailable.'},error.status||502);}
}
