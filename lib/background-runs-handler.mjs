import { parseWorkflowSchedule } from './workflow-schedule.mjs';
import { taskCapability } from '../team-plan.js';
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
  if(request.method==='GET' && url.searchParams.has('memory')){
   const {data,error}=await owner.db.rpc('office_memory',{wid:workspaceId});
   if(error)fail('Office memory could not be loaded.',503);
   return json({decisions:data});
  }
  if(request.method==='POST' && body.operation==='decision'){
   if(!['owner','admin'].includes(owner.workspaceRole))fail('Workspace manager access required.',403);
   if(typeof body.topic!=='string'||! /^[a-z0-9][a-z0-9-]{0,47}$/.test(body.topic)||
      typeof body.text!=='string'||!body.text.trim()||body.text.length>600||
      (body.version!=null && (!Number.isSafeInteger(body.version)||body.version<1)))fail('Invalid decision.');
   const {data,error}=await owner.db.rpc('save_office_decision',{wid:workspaceId,topic_key:body.topic,decision_text:body.text,
    expected_version:body.version??null,source_run_id:body.sourceRun??null,source_message_id:body.sourceMessage??null,confirmation:body.confirmation??null});
   if(error)fail(error.code==='42501'?'Access denied.':'Office decision could not be saved.',error.code==='42501'?403:409);
   return json(data);
  }
  if(request.method==='POST' && body.operation==='directive'){
   if(body.deliveryMode!=null && body.deliveryMode!=='queued')fail('Invalid delivery mode.');
   if(body.deliveryMode==='queued' && body.spread!==false)fail('Queued notes must target one employee.');
   if(typeof body.spread!=='boolean' || typeof body.text!=='string' || !body.text.trim() || body.text.length>1600 ||
      ![body.taskId,body.runId,body.employeeId].every(id=>typeof id==='string' && id.length>0 && id.length<=200) ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(body.messageId||''))fail('Invalid task message.');
   const {data,error}=await owner.db.rpc('send_task_directive',{wid:workspaceId,rid:body.runId,tid:body.taskId,employee:body.employeeId,
    message_id:body.messageId,body_text:body.text.trim(),spread:body.spread,confirmation:body.confirmation||null});
   if(error)fail(error.code==='42501'?'Access denied.':error.code==='P0001'?error.message:'Task message could not be saved.',error.code==='42501'?403:409);
   return json(data);
  }
  if(request.method==='GET' && url.searchParams.has('workflows')) {
   const {data,error}=await owner.db.from('studio_recurring_workflows')
     .select('id,name,prompt,schedule,time_zone,enabled,next_due,last_run_id').eq('workspace_id',workspaceId).order('id');
   if(error)fail('Workflow schedules could not be loaded.',503);
   return json({workflows:data});
  }
  if(request.method==='POST' && body.operation==='schedule') {
   if(!['owner','admin'].includes(owner.workspaceRole))fail('Workspace manager access required.',403);
   const f=body.workflow;
   if(!f || !/^flow-[a-zA-Z0-9-]{1,90}$/.test(f.id) || typeof body.enabled!=='boolean')fail('Invalid workflow.');
   if(body.enabled && (typeof f.name!=='string'||!f.name.trim()||f.name.length>160||typeof f.prompt!=='string'||!f.prompt.trim()||f.prompt.length>6000))fail('Enter a workflow name and instructions.');
   const [minute,days]=body.enabled?parseWorkflowSchedule(f.schedule):[0,[0]];
   const {error}=await owner.db.rpc('configure_studio_workflow',{wid:workspaceId,flow_id:f.id,turn_on:body.enabled,
     flow_name:f.name||'',flow_prompt:f.prompt||'',expression:f.schedule||'',zone_name:f.timeZone||'UTC',day_list:days,minute_number:minute});
   if(error)fail(/cloud model|Emergency stop|Invalid workflow schedule/.test(error.message)?error.message:'The workflow schedule could not be saved.',error.code==='42501'?403:409);
   return json({enabled:body.enabled});
  }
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
  if(goal.tasks.some(task=>task.status!=='Done'&&['connected-action','browser-test','browser-check'].includes(taskCapability(task))))fail('Run this plan in Studio to review connected-app actions or record interactive test results.',409);
  const participants=new Set(['staff-0',...goal.tasks.filter(task=>task.status!=='Done').map(task=>task.assigneeId)]);
  for(const employee of owner.workspace.employees) {
    if(participants.has(employee.id)) assertCloudEmployeeRoute(employee);
  }
  const initial={...goal,status:'Running',approvedAt:goal.approvedAt||new Date().toISOString(),error:'',executionMode:'background'};
  for(const task of initial.tasks)if(task.status!=='Done'){task.status='Planned';task.error='';}
  const {data,error}=await owner.db.rpc('enqueue_workspace_background_run',{target_workspace_id:workspaceId,target_run_id:goal.id,initial_state:initial,actor_user_id:owner.id});
  const finished = error?.message === 'This run is already finished';
  if (error && !finished) fail('The run could not be queued. Refresh the workspace and try again.',503);
  if (!data || finished) {
    const current = await owner.db.from('workspace_runs').select('state').eq('workspace_id',workspaceId).eq('run_id',goal.id).maybeSingle();
    if (current.error || !current.data?.state) fail('The current run state could not be loaded. Refresh the workspace.',503);
    return json({queued:false,run:current.data.state});
  }
  options.onQueued?.(workspaceId,goal.id);
  return json({queued:true,run:initial},202);
 } catch(error) {return json({error:error.status?error.message:'The run request could not be processed.'},error.status||502);}
}
