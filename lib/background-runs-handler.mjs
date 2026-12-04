import { authorize, assertCloudEmployeeRoute } from './runtime-handler.mjs';

const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};

export async function handleBackgroundRuns(request,options={}) {
 try {
  const url=new URL(request.url),raw=request.method==='POST'?await request.text():'';
  if(!['GET','POST'].includes(request.method))return json({error:'Method not allowed.'},405);
  if(raw.length>900000)fail('Run plan is too large.',413);
  let body={};try{body=raw?JSON.parse(raw):{};}catch{fail('Invalid JSON.');}
  const workspaceId=body.workspaceId||url.searchParams.get('workspaceId');
  if(typeof workspaceId!=='string'||!/^workspace-[\w-]{1,120}$/.test(workspaceId))fail('A workspace is required.');
  const owner=await(options.authorize||authorize)(request,workspaceId,false);
  if(request.method==='GET') {
   const runId=url.searchParams.get('runId');if(!runId||runId.length>160)fail('A run ID is required.');
   const {data,error}=await owner.db.from('workspace_runs').select('run_id,status,state,updated_at').eq('workspace_id',workspaceId).eq('run_id',runId).maybeSingle();
   if(error)fail('Run state could not be loaded.',503);return json({run:data});
  }
  if(body.operation!=='enqueue'||!body.goal||typeof body.goal!=='object')fail('A run plan is required.');
  const goal=body.goal;
  if(typeof goal.id!=='string'||goal.id.length>160||!Array.isArray(goal.tasks)||goal.tasks.length<1||goal.tasks.length>12||typeof goal.title!=='string'||!goal.title.trim()||goal.title.length>2000)fail('The run plan is invalid.');
  const employeeIds=new Set((owner.workspace?.employees||[]).map(person=>person.id));
  for(const task of goal.tasks)if(typeof task.id!=='string'||!employeeIds.has(task.assigneeId)||typeof task.title!=='string'||task.title.length>2000)fail('The plan contains an employee or task that is not in this workspace.');
  if(goal.tasks.some(task=>task.status!=='Done'&&task.useConnections))fail('This plan includes connected-app work. Run it in Studio so each external action can be reviewed and approved.',409);
  const participants=new Set(['staff-0',...goal.tasks.filter(task=>task.status!=='Done').map(task=>task.assigneeId)]);
  for(const employee of owner.workspace.employees) {
    if(participants.has(employee.id)) assertCloudEmployeeRoute(employee);
  }
  const initial={...goal,status:'Running',approvedAt:goal.approvedAt||new Date().toISOString(),error:'',executionMode:'background'};
  for(const task of initial.tasks)if(task.status!=='Done'){task.status='Planned';task.error='';}
  const {data,error}=await owner.db.rpc('enqueue_workspace_background_run',{target_workspace_id:workspaceId,target_run_id:goal.id,initial_state:initial,actor_user_id:owner.id});
  if(error)fail('The run could not be queued. Update the workspace database migration and try again.',503);
  options.onQueued?.(workspaceId,goal.id);
  return json({queued:Boolean(data),run:initial},202);
 } catch(error) {return json({error:error.status?error.message:'The run request could not be processed.'},error.status||502);}
}
