// Keys deliberately live only in this tab, never in snapshots or browser storage.
export function createRuntimeClient({getContext,getToken,fetcher=fetch,onUsage=()=>{}}) {
  const routes=new Map();
  const scope=ctx=>JSON.stringify([ctx.userId,ctx.workspaceId]);
  const key=(ctx,id)=>scope(ctx)+':'+id;
  async function request(path,payload,signal) {
    const ctx=getContext();
    const scopeKey=scope(ctx);
    const token=await getToken();
    if(scope(getContext())!==scopeKey) throw new Error('Workspace changed. Please retry.');
    if(path==='/api/routes/clear-key') {
      const saved=routes.get(key(ctx,payload.employeeId));
      if(saved) saved.apiKey='';
      return {route:saved?summary(saved):null};
    }
    let body=payload?{...payload,workspaceId:ctx.workspaceId}:undefined;
    if(path==='/api/chat'||path==='/api/actions'&&payload?.operation==='prepare') {
      const route=routes.get(key(ctx,payload.employeeId));
      if(!route) throw new Error('Configure this employee’s model in this tab first.');
      body.route={...route};
    }
    if(path==='/api/routes' && payload) {
      const previous=routes.get(key(ctx,payload.employeeId));
      // Never carry a key across providers or endpoints.
      body.apiKey=payload.apiKey || (previous?.provider===payload.provider && previous?.baseUrl===payload.baseUrl?previous.apiKey:'') || '';
    }
    const target=['/api/routes','/api/integrations','/api/actions'].includes(path) && !payload?path+'?workspaceId='+encodeURIComponent(ctx.workspaceId):path;
    const response=await fetcher(target,{method:body?'POST':'GET',headers:{...(body?{'content-type':'application/json'}:{}),...(token?{authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined,signal});
    const data=await response.json().catch(()=>({}));
    if(!response.ok) throw new Error(data.error || 'Runtime request failed.');
    if(scope(getContext())!==scopeKey) throw new Error('Workspace changed. The response was not applied.');
    if(path==='/api/routes' && payload) routes.set(key(ctx,payload.employeeId),{...data.route,apiKey:body.apiKey});
    if(path==='/api/routes' && !payload) data.routes=Array.from(routes.entries()).filter(([k])=>k.startsWith(scopeKey+':')).map(([,r])=>summary(r));
    if(path==='/api/chat'||path==='/api/actions'&&data.usage) onUsage({...data,employeeId:payload.employeeId});
    return data;
  }
  function summary(route) { const {apiKey,...rest}=route;return {...rest,keyConfigured:Boolean(apiKey)}; }
  return {request,clear(){routes.clear();}};
}
