import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';import {webcrypto} from 'node:crypto';
import {unfinishedDependencies,parseTeamPlan} from '../team-plan.js';
const source=readFileSync(new URL('../app.js',import.meta.url),'utf8');
function fn(name){const start=source.search(new RegExp('^  (?:async )?function '+name+'\\(','m'));assert(start>=0,name);const next=source.slice(start+1).search(/^  (?:async )?function /m);return source.slice(start,start+1+next).replace(/\n  const state = loadSaved\(\);[\s\S]*$/,'');}
function harness(){const people=[{id:'staff-0',name:'Manager'},{id:'staff-1',name:'Ada'}];const c=vm.createContext({cloudUser:null,workspaceStore:null,workspaceSubscription:null,cloudSaveTimer:null,cloudSaveChain:Promise.resolve(),cloudRevision:null,cloudRevisions:{},cloudSessionGeneration:0,cloudRestoreInProgress:false,console,Date,JSON,Math,crypto:webcrypto,STORE:'test',localStorage:{getItem:()=>null,setItem:()=>{},removeItem:()=>{}},seedEmployees:()=>structuredClone(people),hasLegacyEmployeeName:()=>false,render:()=>{},renderWorkspaceMenu:()=>{},queueCloudSave:()=>{},saveDraft:()=>{},toast:()=>{},ui:(tr,en)=>en,handleOfficeIntent:()=>false,routeReady:()=>true,workspaceModelContext:()=>'',finishOfficeActivity:()=>{},syncRuntime:()=>{},unfinishedDependencies,parseTeamPlan,document:{querySelector:()=>null}});
for(const name of ['loadSaved','scrubSecrets','persistedWorkspaceData','persistedSnapshot','saveLocalSnapshot','persist','applySnapshot','workInFlight','canChangeWorkspace','switchWorkspace','flushCloudSave','parseManagerPlan','submitGoal','syncTask','runGoal'])vm.runInContext(fn(name),c);
c.state=c.loadSaved({workspaces:[{id:'workspace-A',name:'A',data:{}},{id:'workspace-B',name:'B',data:{}}],activeWorkspaceId:'workspace-A'});c.state.apiOnline=true;c.state.dmPending={};c.employee=id=>c.state.employees.find(p=>p.id===id);c.findEmployee=name=>c.state.employees.find(p=>p.name===name);c.addActivity=(text,kind)=>c.state.activity.push({text,kind});return c;}
test('workspace switch is blocked while planning; delayed plan stays in its originating workspace',async()=>{const c=harness();let finish;c.apiRequest=()=>new Promise(r=>finish=r);const plan=c.submitGoal('Goal A');c.switchWorkspace('workspace-B');assert.equal(c.state.activeWorkspaceId,'workspace-A');finish({text:JSON.stringify({tasks:[{title:'Task',assigneeId:'staff-1'}]})});await plan;assert.equal(c.state.goals.length,1);c.switchWorkspace('workspace-B');assert.equal(c.state.goals.length,0);});
test('cloud team run saves the running checkpoint before calling an employee model',async()=>{const c=harness();let release;let modelCalls=0;let checkpoints=0;c.cloudUser={id:'account-A'};c.state.goals=[{id:'goal-1',title:'Outcome',status:'Planned',tasks:[{id:'task-1',goalId:'goal-1',title:'Write a result',assigneeId:'staff-1',assignee:'Ada',status:'Planned',dependsOn:[]}]}];c.state.tasks=c.state.goals[0].tasks;c.flushCloudSave=()=>{checkpoints++;return checkpoints===1?new Promise(resolve=>{release=resolve;}):Promise.resolve();};c.apiRequest=async()=>{modelCalls++;return {text:'Result'}};const running=c.runGoal('goal-1');await new Promise(resolve=>setImmediate(resolve));assert.equal(modelCalls,0);release();await running;assert.equal(modelCalls,2);assert.equal(c.state.goals[0].status,'Done');});
test('stop during final employee request prevents subsequent manager review and survives reload',async()=>{const c=harness();let finish;let calls=0;const task={id:'t1',title:'Task',status:'Planned',assigneeId:'staff-1'};c.state.goals=[{id:'g1',title:'Goal',tasks:[task]}];c.state.tasks=[task];c.apiRequest=()=>{calls++;return new Promise(r=>finish=r);};const pending=c.runGoal('g1');c.state.emergency=true;finish({text:'Result'});await pending;assert.equal(calls,1);assert.equal(c.state.goals[0].status,'Needs attention');assert.equal(c.loadSaved(c.persistedSnapshot()).emergency,true);});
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
