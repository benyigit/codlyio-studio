// Local-runtime keys stay in this tab only. Cloud-runtime keys are saved in the
// server-side encrypted model-route vault and are never cached by this client.
export function createRuntimeClient({getContext,getToken,fetcher=fetch,onUsage=()=>{}}) {
  const routes=new Map();
  let runtimeMode='cloud';
  const scope=ctx=>JSON.stringify([ctx.userId,ctx.workspaceId]);
  const key=(ctx,id)=>scope(ctx)+':'+id;
  async function request(path,payload,signal) {
    const ctx=getContext();
    const scopeKey=scope(ctx);
    const token=await getToken();
    if(scope(getContext())!==scopeKey) throw new Error('Workspace changed. Please retry.');
    let body=payload?{...payload,workspaceId:ctx.workspaceId}:undefined;
    if(path==='/api/routes'&&payload?.clearKey&&runtimeMode==='local') {
      const saved=routes.get(key(ctx,payload.employeeId));
      if(!saved)return {route:null};
      body={...saved,apiKey:'',workspaceId:ctx.workspaceId};
    }
    if(runtimeMode==='local'&&(path==='/api/chat'||path==='/api/actions'&&payload?.operation==='prepare')) {
      const route=routes.get(key(ctx,payload.employeeId));
      if(!route) throw new Error('Configure this employee’s model in this tab first.');
      body.route={...route};
    }
    if(path==='/api/routes' && payload) {
      const previous=routes.get(key(ctx,payload.employeeId));
      if(runtimeMode==='local'&&!payload.clearKey) {
        // Never carry a local key across providers or endpoints.
        body.apiKey=payload.apiKey || (previous?.provider===payload.provider && previous?.baseUrl===payload.baseUrl?previous.apiKey:'') || '';
      }
    }
    const target=['/api/routes','/api/integrations','/api/actions'].includes(path) && !payload?path+'?workspaceId='+encodeURIComponent(ctx.workspaceId):path.startsWith('/api/runs')&&!payload?path+(path.includes('?')?'&':'?')+'workspaceId='+encodeURIComponent(ctx.workspaceId):path;
    const method=path==='/api/routes'&&payload?.clearKey&&runtimeMode==='cloud'?'DELETE':body?'POST':'GET';
    const response=await fetcher(target,{method,headers:{...(body?{'content-type':'application/json'}:{}),...(token?{authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined,signal});
    const data=await response.json().catch(()=>({}));
    if(!response.ok) throw new Error(data.error || 'Runtime request failed.');
    if(scope(getContext())!==scopeKey) throw new Error('Workspace changed. The response was not applied.');
    if(path==='/api/health') runtimeMode=data.mode||'cloud';
    if(path==='/api/routes' && payload && runtimeMode==='local'&&!payload.clearKey) routes.set(key(ctx,payload.employeeId),{...body,baseUrl:data.route?.baseUrl||body.baseUrl});
    if(path==='/api/routes' && payload?.clearKey&&runtimeMode==='local') {
      const saved=routes.get(key(ctx,payload.employeeId));if(saved)saved.apiKey='';
      data.route=saved?summary(saved):null;
    }
    if(path==='/api/routes' && !payload && runtimeMode==='local') data.routes=Array.from(routes.entries()).filter(([k])=>k.startsWith(scopeKey+':')).map(([,r])=>summary(r));
    if(path==='/api/chat'||path==='/api/actions'&&data.usage) onUsage({...data,employeeId:payload.employeeId});
    return data;
  }
  function summary(route) { const {apiKey,...rest}=route;return {...rest,keyConfigured:Boolean(apiKey)}; }
  return {request,clear(){routes.clear();}};
}
