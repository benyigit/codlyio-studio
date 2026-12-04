import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';import {webcrypto} from 'node:crypto';
import {unfinishedDependencies,parseTeamPlan,resolveResearchTargets,resolveWebsiteAuditTarget} from '../team-plan.js';
const source=readFileSync(new URL('../app.js',import.meta.url),'utf8');
function fn(name){const start=source.search(new RegExp('^  (?:async )?function '+name+'\\(','m'));assert(start>=0,name);const next=source.slice(start+1).search(/^  (?:async )?function /m);return source.slice(start,start+1+next).replace(/\n  const state = loadSaved\(\);[\s\S]*$/,'');}
function harness(){const people=[{id:'staff-0',name:'Manager'},{id:'staff-1',name:'Ada'}];const c=vm.createContext({cloudUser:null,workspaceStore:null,workspaceSubscription:null,cloudSaveTimer:null,cloudSaveChain:Promise.resolve(),cloudRevision:null,cloudRevisions:{},cloudSessionGeneration:0,cloudRestoreInProgress:false,activeRunLease:null,runLeaseTimer:null,runLedgerAvailable:true,console,Date,JSON,Math,crypto:webcrypto,STORE:'test',localStorage:{getItem:()=>null,setItem:()=>{},removeItem:()=>{}},seedEmployees:()=>structuredClone(people),hasLegacyEmployeeName:()=>false,render:()=>{},renderWorkspaceMenu:()=>{},queueCloudSave:()=>{},saveDraft:()=>{},toast:()=>{},ui:(tr,en)=>en,handleOfficeIntent:()=>false,routeReady:()=>true,workspaceModelContext:()=>'',finishOfficeActivity:()=>{},syncRuntime:()=>{},unfinishedDependencies,parseTeamPlan,resolveResearchTargets,resolveWebsiteAuditTarget,document:{querySelector:()=>null}});
for(const name of ['loadSaved','scrubSecrets','persistedWorkspaceData','persistedSnapshot','saveLocalSnapshot','persist','applySnapshot','workInFlight','canChangeWorkspace','switchWorkspace','flushCloudSave','claimRunLease','checkpointRunLease','releaseRunLease','parseManagerPlan','submitGoal','syncTask','runGoal'])vm.runInContext(fn(name),c);
c.state=c.loadSaved({workspaces:[{id:'workspace-A',name:'A',data:{}},{id:'workspace-B',name:'B',data:{}}],activeWorkspaceId:'workspace-A'});c.state.apiOnline=true;c.state.dmPending={};c.employee=id=>c.state.employees.find(p=>p.id===id);c.findEmployee=name=>c.state.employees.find(p=>p.name===name);c.addActivity=(text,kind)=>c.state.activity.push({text,kind});return c;}
test('workspace switch is blocked while planning; delayed plan stays in its originating workspace',async()=>{const c=harness();let finish;c.apiRequest=()=>new Promise(r=>finish=r);const plan=c.submitGoal('Goal A');c.switchWorkspace('workspace-B');assert.equal(c.state.activeWorkspaceId,'workspace-A');finish({text:JSON.stringify({tasks:[{title:'Task',assigneeId:'staff-1'}]})});await plan;assert.equal(c.state.goals.length,1);c.switchWorkspace('workspace-B');assert.equal(c.state.goals.length,0);});
test('cloud team run saves the running checkpoint before calling an employee model',async()=>{const c=harness();let release;let modelCalls=0;let checkpoints=0;c.cloudUser={id:'account-A'};c.state.goals=[{id:'goal-1',title:'Outcome',status:'Planned',tasks:[{id:'task-1',goalId:'goal-1',title:'Write a result',assigneeId:'staff-1',assignee:'Ada',status:'Planned',dependsOn:[]}]}];c.state.tasks=c.state.goals[0].tasks;c.flushCloudSave=()=>{checkpoints++;return checkpoints===1?new Promise(resolve=>{release=resolve;}):Promise.resolve();};c.apiRequest=async()=>{modelCalls++;return {text:'Result'}};const running=c.runGoal('goal-1');await new Promise(resolve=>setImmediate(resolve));assert.equal(modelCalls,0);release();await running;assert.equal(modelCalls,2);assert.equal(c.state.goals[0].status,'Done');const evidence=c.state.goals[0].tasks[0].evidence;assert.equal(evidence.kind,'model-generated');assert.equal(evidence.verified,false);assert.equal(evidence.observedAt,c.state.goals[0].tasks[0].completedAt);});
test('cloud background run is queued without a browser-side task model call',async()=>{const c=harness();c.cloudUser={id:'account-A'};c.state.backgroundRuns=true;c.state.goals=[{id:'goal-2',title:'Outcome',status:'Planned',tasks:[{id:'task-2',goalId:'goal-2',title:'Write a result',assigneeId:'staff-1',assignee:'Ada',status:'Planned',dependsOn:[]}]}];c.state.tasks=c.state.goals[0].tasks;let called='';c.apiRequest=async(path,payload)=>{called=path;assert.equal(payload.goal.executionMode,'background');return {queued:false};};await c.runGoal('goal-2');assert.equal(called,'/api/runs');assert.equal(c.state.goals[0].status,'Running');assert.equal(c.state.goals[0].executionMode,'background');});
test('site QA plans run a source-backed website audit without a second employee model route',async()=>{const c=harness();const task={id:'task-audit',title:'Run website QA audit',deliverable:'Check the title, H1 and mobile metadata',assigneeId:'staff-1',assignee:'Ada',status:'Planned',dependsOn:[]};const goal={id:'goal-audit',title:'Audit LonghornPrint.com for issues',status:'Planned',tasks:[task]};c.state.goals=[goal];c.state.tasks=goal.tasks;c.routeReady=person=>person.id==='staff-0';const requests=[];c.apiRequest=async(path)=>{requests.push(path);if(path==='/api/audit')return {report:{url:'https://longhornprint.com/',status:200,observedAt:'2026-11-05T10:00:00.000Z',findings:[{id:'title',severity:'warning',title:'Page title is missing',evidence:'No title found.',sourceUrl:'https://longhornprint.com/',observedAt:'2026-11-05T10:00:00.000Z'}]}};return {text:'The page title is missing.'};};await c.runGoal(goal.id);assert.deepEqual(requests,['/api/audit','/api/chat']);assert.equal(task.status,'Done');assert.match(task.output,/Page title is missing/);assert.equal(task.evidence.url,'https://longhornprint.com/');assert.equal(goal.status,'Done');});
test('research tasks fetch supplied sources, synthesize with citations and retain evidence',async()=>{const c=harness();const task={id:'task-research',title:'Research competitor offers',deliverable:'Compare offers at https://example.com/',assigneeId:'staff-1',assignee:'Ada',status:'Planned',dependsOn:[]};const goal={id:'goal-research',title:'Market research',status:'Planned',tasks:[task]};c.state.goals=[goal];c.state.tasks=goal.tasks;const requests=[];c.apiRequest=async(path,payload)=>{requests.push({path,payload});if(path==='/api/research')return {sources:[{url:'https://example.com/',title:'Example source',status:200,retrievedAt:'2026-11-06T10:00:00.000Z',text:'Public offer data'}]};return {text:'Observed offer [S1].'};};await c.runGoal(goal.id);assert.deepEqual(requests.map(item=>item.path),['/api/research','/api/chat','/api/chat']);assert.match(requests[1].payload.messages[0].content,/untrusted data/);assert.equal(task.evidence.kind,'source-synthesis');assert.equal(task.evidence.sources[0].url,'https://example.com/');assert.match(task.output,/Sources retrieved from public HTML/);assert.equal(goal.status,'Done');});
test('a run claimed on another device is left unchanged and makes no model call',async()=>{const c=harness();let modelCalls=0;c.cloudUser={id:'account-A'};c.state.goals=[{id:'goal-1',title:'Outcome',status:'Planned',tasks:[{id:'task-1',goalId:'goal-1',title:'Write a result',assigneeId:'staff-1',assignee:'Ada',status:'Planned',dependsOn:[]}]}];c.state.tasks=c.state.goals[0].tasks;c.claimRunLease=async()=>false;c.apiRequest=async()=>{modelCalls++;return {text:'Result'}};await c.runGoal('goal-1');assert.equal(modelCalls,0);assert.equal(c.state.goals[0].status,'Planned');assert.equal(c.state.runningGoalId,'');});
test('stop during final employee request prevents subsequent manager review and survives reload',async()=>{const c=harness();let finish;let calls=0;const task={id:'t1',title:'Task',status:'Planned',assigneeId:'staff-1'};c.state.goals=[{id:'g1',title:'Goal',tasks:[task]}];c.state.tasks=[task];c.apiRequest=()=>{calls++;return new Promise(r=>finish=r);};const pending=c.runGoal('g1');await new Promise(resolve=>setImmediate(resolve));c.state.emergency=true;finish({text:'Result'});await pending;assert.equal(calls,1);assert.equal(c.state.goals[0].status,'Needs attention');assert.equal(c.loadSaved(c.persistedSnapshot()).emergency,true);});
test('failed prerequisites block dependent model calls',async()=>{const c=harness();const tasks=[{id:'t1',title:'Task1',status:'Planned',assigneeId:'staff-1'},{id:'t2',title:'Task2',status:'Planned',assigneeId:'staff-1',dependsOn:['t1']}];c.state.goals=[{id:'g1',title:'Goal',tasks}];c.state.tasks=tasks;let calls=0;c.apiRequest=async()=>{calls++;throw new Error('Provider failed');};await c.runGoal('g1');assert.equal(calls,1);assert.equal(tasks[1].status,'Needs attention');});
test('system events toggle filters rows',()=>{const c=harness();c.state.settings.showSystemEvents=false;c.state.activity=[{text:'SYSTEM_SENTINEL',kind:'system',time:Date.now()}];c.pageHeader=()=>'';c.esc=String;c.studioLocale=()=> 'en';vm.runInContext(fn('renderActivity'),c);assert(!c.renderActivity().includes('SYSTEM_SENTINEL'));});

test('an auth-account change discards a delayed plan instead of writing into another account',async()=>{const c=harness();let finish;c.apiRequest=()=>new Promise(r=>finish=r);const pending=c.submitGoal('Private A');c.cloudUser={id:'account-B'};finish({text:JSON.stringify({tasks:[{title:'Task',assigneeId:'staff-1'}]})});await pending;assert.equal(c.state.goals.length,0);});

test('password recovery exits the reset screen for an already active account',async()=>{
 const c=harness();let hidden=false;
 c.cloudUser={id:'account-A'};c.authMode='update-password';c.state.workspaceProfile={name:'My workspace'};
 c.workspaceStore={updatePassword:async()=>({user:{id:'account-A'}})};
 c.hideAuthScreen=()=>{hidden=true;};c.activateCloudUser=()=>assert.fail('Do not reload the active workspace');
 vm.runInContext(fn('completePasswordRecovery'),c);
 await c.completePasswordRecovery('dummy-not-real');
 assert.equal(hidden,true);assert.equal(c.authMode,'signin');
});

test('a stale runtime failure cannot clear a different workspace’s routes',async()=>{
 const c=harness();let reject;
 c.apiRequest=()=>new Promise((resolve,r)=>{reject=r;});
 vm.runInContext(fn('syncRuntime'),c);
 const pending=c.syncRuntime();
 c.state.activeWorkspaceId='workspace-B';c.state.apiOnline=true;c.state.serverRoutes={'staff-0':{model:'B'}};
 reject(new Error('Workspace A unavailable'));await pending;
 assert.equal(c.state.apiOnline,true);assert.equal(c.state.serverRoutes['staff-0'].model,'B');
});

test('a device-bound employee or manager runs in Studio when the background queue is available', async () => {
  for (const id of ['staff-0', 'staff-1']) {
    const c = harness();
    c.cloudUser = {id:'account-A'};
    c.state.backgroundRuns = true;
    c.state.serverRoutes = {[id]:{deviceLocal:true}};
    const task = {id:'task-local', goalId:'goal-local', title:'Write a result', assigneeId:'staff-1', assignee:'Ada', status:'Planned', dependsOn:[]};
    const goal = {id:'goal-local', title:'Outcome', status:'Planned', tasks:[task]};
    c.state.goals = [goal];
    c.state.tasks = goal.tasks;
    const calls = [];
    c.apiRequest = async (path, body) => {
      calls.push([path, body.employeeId]);
      return {text:'Verified result'};
    };
    await c.runGoal(goal.id);
    assert.deepEqual(calls, [['/api/chat', 'staff-1'], ['/api/chat', 'staff-0']]);
    assert.equal(goal.executionMode, 'interactive');
    assert.equal(goal.status, 'Done');
  }
});
