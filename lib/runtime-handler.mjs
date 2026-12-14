import { budgetedModelCall } from './model-budget.mjs';
import { createClient } from '@supabase/supabase-js';
import { callModel, getProviderUrl, listCloudModels, routeSummary } from './model-runtime.mjs';
import { createModelRouteVaultFromEnv, modelVaultCapabilities } from './model-route-vault.mjs';
const providers = new Set(['OpenAI-compatible','Anthropic','Google Gemini','OpenRouter','Ollama','LM Studio','Custom endpoint']);
const cloudHosts = { 'OpenAI-compatible':'api.openai.com', Anthropic:'api.anthropic.com', 'Google Gemini':'generativelanguage.googleapis.com', OpenRouter:'openrouter.ai' };
const fail = (message, status=400) => { throw Object.assign(new Error(message), {status}); };
const json = (data,status=200) => Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
export function assertCloudEmployeeRoute(employee) {
  if (['LM Studio','Ollama','Custom endpoint'].includes(employee?.provider)) {
    fail('This employee uses a local model. Open Studio on the connected device or select a cloud model for background work.',409);
  }
}
export function validateRoute(input, local=false, requireModel=true) {
  if (!input || !/^staff-\d+$/.test(input.employeeId || '')) fail('Choose a valid employee.');
  if (!providers.has(input.provider)) fail('Choose a supported provider.');
  const model=typeof input.model==='string'?input.model.trim():'';
  if (requireModel && !model || model.length>200) fail('Enter a model ID.');
  const route={employeeId:input.employeeId,provider:input.provider,model,baseUrl:String(input.baseUrl||'').trim(),apiKey:String(input.apiKey||'').trim()};
  if(route.apiKey.length>8000 || route.baseUrl.length>1000) fail('Route is too long.');
  const url=getProviderUrl(route);
  if(url.username || url.password || url.search || url.hash) fail('The base URL cannot contain credentials, query parameters or fragments.');
  if (!local && (url.protocol!=='https:' || url.port && url.port!=='443' || cloudHosts[route.provider]!==url.hostname)) fail('This provider endpoint is available only in the local runtime. Use an official cloud provider endpoint on Studio.');
  route.baseUrl=url.toString().replace(/\/$/,'');
  return route;
}
export async function authorize(request, workspaceId, local=false) {
  const url=process.env.CODLY_SUPABASE_URL;
  const key=process.env.CODLY_SUPABASE_PUBLISHABLE_KEY;
  if(local && !url && !key) return {id:'local'};
  if(!url || !key) fail('Authentication is not configured on this deployment.',503);
  const token=request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
  if(!token) fail('Sign in before using a model.',401);
  const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:`Bearer ${token}`}}});
  const {data,error}=await client.auth.getUser(token);
  if(error || !data.user) fail('Your session expired. Sign in again.',401);
  const {data:workspaceRow,error:workspaceError}=await client.from('workspaces').select('id,owner_user_id,composio_scope_id').eq('id',workspaceId).maybeSingle();
  if(workspaceError) {
    if(workspaceError.code==='PGRST205' || workspaceError.code==='42P01') {
      const {data:legacy,error:legacyError}=await client.from('workspace_snapshots').select('data').eq('user_id',data.user.id).maybeSingle();
      if(legacyError) fail('Workspace access could not be checked.',503);
      const allowed=legacy?.data?.workspaces?.some(item=>item.id===workspaceId) || (legacy && !legacy.data.workspaces?.length && workspaceId==='workspace-default');
      if(!allowed) fail('You are not a member of this workspace.',403);
      const legacyWorkspace=legacy.data.workspaces?.find(item=>item.id===workspaceId)?.data || legacy.data;
      return {...data.user, workspaceId, workspaceOwnerId:data.user.id, composioScopeId:workspaceId, integrationScopeId:workspaceId, workspaceRole:'owner', budgets:legacyWorkspace.settings?.budgets || {}, workspace:legacyWorkspace, db:client};
    }
    fail('Workspace membership could not be checked.',503);
  }
  if(!workspaceRow) fail('You are not a member of this workspace.',403);
  const {data:document,error:documentError}=await client.from('workspace_snapshots').select('data').eq('workspace_id',workspaceId).maybeSingle();
  if(documentError) fail('Workspace access could not be checked.',503);
  if(!document) fail('Workspace data is not available to this account.',403);
  const workspace=document.data || {};
  const integrationScopeId=workspaceRow.owner_user_id===data.user.id ? workspaceRow.composio_scope_id : workspaceId;
  const membership=await client.from('workspace_members').select('role').eq('workspace_id',workspaceId).eq('user_id',data.user.id).maybeSingle();
  if(membership.error || !membership.data) fail('You are not a member of this workspace.',403);
  return {...data.user, workspaceId, workspaceOwnerId:workspaceRow.owner_user_id, composioScopeId:workspaceRow.composio_scope_id, integrationScopeId, workspaceRole:membership.data.role, budgets:workspace.settings?.budgets || {}, workspace, db:client};
}
export async function handleRuntime(request, options={}) {
  try {
    const url=new URL(request.url);
    const operation=options.operation || url.pathname.split('/').pop();
    const env=options.env || process.env;
    const capabilities=options.local ? {modelRouteVaultReady:false,backgroundRuns:false} : modelVaultCapabilities(env);
    if(operation==='health' && request.method==='GET') {
      return json({ok:true,mode:options.local?'local':'cloud',...capabilities,version:'0.2.0'});
    }
    if(!['routes','chat'].includes(operation)) return json({error:'Endpoint not found.'},404);
    if(!['GET','POST','DELETE'].includes(request.method) || operation==='chat' && request.method!=='POST' || operation==='routes' && request.method==='DELETE' && options.local) return json({error:'Method not allowed.'},405);
    const raw=['POST','DELETE'].includes(request.method)?await request.text():'';
    if(raw.length>1_000_000) fail('Request is too large.',413);
    let body;try {body=raw?JSON.parse(raw):{};}catch {fail('Invalid JSON.');}
    const workspaceId=body.workspaceId || url.searchParams.get('workspaceId');
    if(typeof workspaceId!=='string' || !/^workspace-[\w-]{1,120}$/.test(workspaceId)) fail('A workspace is required.');
    const owner = await (options.authorize || authorize)(request,workspaceId,Boolean(options.local));
    if(operation==='routes' && request.method==='GET') {
      if(options.local) return json({routes:[],persistent:false});
      if(!options.routeVault&&!capabilities.modelRouteVaultReady) return json({routes:[],persistent:false,setupRequired:true});
      const vault=options.routeVault||createModelRouteVaultFromEnv(env,owner.db);
      return json({routes:await vault.list(workspaceId,owner.id),persistent:true});
    }
    if(operation==='routes' && request.method==='DELETE') {
      if(!/^staff-\d+$/.test(body.employeeId||'')) fail('Choose a valid employee.');
      if(!['owner','admin'].includes(owner.workspaceRole)) fail('Workspace manager access required.',403);
      const vault=options.routeVault||createModelRouteVaultFromEnv(env,owner.db);
      const previous=await vault.get(workspaceId,body.employeeId,owner.id);
      if(!previous) return json({route:null,persistent:true});
      await vault.clearKey(workspaceId,body.employeeId,owner.id);
      return json({route:{...routeSummary({...previous,apiKey:''}),keyConfigured:false},persistent:true});
    }
    if(operation==='routes') {
      const discover=body.operation==='listModels';
      const route=validateRoute(body,Boolean(options.local)&&!discover,!discover);
      if(options.local && !discover) return json({route:routeSummary(route),persistent:false});
      if(!(options.local && owner.id==='local') && !['owner','admin'].includes(owner.workspaceRole)) fail('Workspace manager access required.',403);
      let vault;
      if(!options.local && (!discover || !route.apiKey)) {
        if(!options.routeVault&&!capabilities.modelRouteVaultReady) fail('Encrypted model-key storage is not configured on this server.',503);
        vault=options.routeVault||createModelRouteVaultFromEnv(env,owner.db);
      }
      if(!route.apiKey && vault) {
        const previous=await vault.get(workspaceId,route.employeeId,owner.id);
        if(previous&&previous.provider===route.provider&&previous.baseUrl===route.baseUrl) route.apiKey=previous.apiKey;
      }
      if(!route.apiKey) fail('Enter an API key for this provider.',400);
      if(discover) {
        route.signal=AbortSignal.any([request.signal,AbortSignal.timeout(12_000)]);
        return json({models:await listCloudModels(route,options.fetcher)});
      }
      await vault.save(workspaceId,owner.id,route);
      return json({route:routeSummary(route),persistent:true});
    }
    const route=options.local
      ?validateRoute(body.route,true)
      :await (async()=>{
        if(!/^staff-\d+$/.test(body.employeeId||'')) fail('Choose a valid employee.');
        if(body.route?.employeeId&&body.route.employeeId!==body.employeeId) fail('Employee and route do not match.');
        assertCloudEmployeeRoute(owner.workspace?.employees?.find(person=>person.id===body.employeeId));
        const vault=options.routeVault||createModelRouteVaultFromEnv(env,owner.db);
        const stored=await vault.get(workspaceId,body.employeeId,owner.id);
        if(!stored) fail('Configure this employee’s model in the workspace settings first.',409);
        if(!stored.apiKey) fail('This employee’s provider key is missing. Ask a workspace manager to reconnect it.',409);
        return validateRoute({...stored,employeeId:body.employeeId},false);
      })();
    if(route.employeeId!==body.employeeId) fail('Employee and route do not match.');
    if(!Array.isArray(body.messages) || !body.messages.length || body.messages.length>30) fail('Send between 1 and 30 messages.');
    const messages=body.messages.map(item=>{
      if(!['system','user','assistant'].includes(item?.role) || typeof item.content!=='string' || !item.content.trim() || item.content.length>100_000) fail('Invalid message.');
      return {role:item.role,content:item.content};
    });
    route.signal=AbortSignal.any([request.signal,AbortSignal.timeout(50_000)]);
    const budgets=options.local && owner.id==='local' ? body.deviceBudget : owner.budgets;
    const result=await budgetedModelCall({...owner,workspaceId,budgets},route,messages,{call:options.callModel || callModel,fetcher:options.fetcher,local:options.local,env});
    return json({text:result.text,usage:result.usage && result.costMicros!=null ? {...result.usage,costMicros:result.costMicros} : result.usage,costMicros:result.costMicros ?? null,provider:route.provider,model:route.model});
  } catch(error) {
    const status=error.status || (error.name==='TimeoutError'?504:502);
    return json({error: status===502?'The model provider could not complete the request. Check the model ID, key and provider balance.':error.message || 'Request failed.'},status);
  }
}
