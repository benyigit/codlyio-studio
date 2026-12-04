import test from 'node:test';import assert from 'node:assert/strict';
import { parseTeamPlan,unfinishedDependencies,completedOutputs,usageTokens,resolveWebsiteAuditTarget,resolveResearchTargets,outputEvidenceKind } from '../team-plan.js';
import { recoverAsCopies } from '../workspace-recovery.js';
const employees=[{id:'staff-1',name:'Ada',department:'Software Development'}];
test('plan supports nine steps and preserves dependency order and actual assignees',()=>{
 const input={summary:'Nine steps',tasks:Array.from({length:9},(_,i)=>({title:'Step '+i,assigneeId:'staff-1',dependsOn:i?[i]:[]}))};
 const plan=parseTeamPlan(JSON.stringify(input),employees,'test');assert.equal(plan.tasks.length,9);
 assert.equal(unfinishedDependencies(plan.tasks[1],plan.tasks).length,1);plan.tasks[0].status='Done';assert.equal(unfinishedDependencies(plan.tasks[1],plan.tasks).length,0);
 assert.equal(plan.tasks[0].assignee,'Ada');
});
test('site audit tasks resolve only explicit public HTTPS targets',()=>{
 const goal={title:'Audit LonghornPrint.com for homepage issues'};
 assert.equal(resolveWebsiteAuditTarget({title:'Run a website QA audit',deliverable:'Record findings'},goal),'https://longhornprint.com/');
 assert.equal(resolveWebsiteAuditTarget({title:'Research the market',deliverable:'Compare competitors'},goal),'');
 assert.equal(resolveWebsiteAuditTarget({title:'Audit the site',deliverable:'https://127.0.0.1/admin'},{title:'Check this site'}),'');
 assert.equal(resolveWebsiteAuditTarget({title:'SEO audit',deliverable:'http://example.com'},{title:'Review landing page'}),'');
});
test('research tasks resolve at most three explicit HTTPS source URLs',()=>{
 const goal={title:'Compare public sources'};
 assert.deepEqual(resolveResearchTargets({title:'Research competitors',deliverable:'Compare https://one.example and https://two.example plus https://three.example https://four.example'},goal),['https://one.example/','https://two.example/','https://three.example/']);
 assert.deepEqual(resolveResearchTargets({title:'Draft a campaign',deliverable:'Use https://one.example'},goal),[]);
 assert.deepEqual(resolveResearchTargets({title:'Research a site',deliverable:'Use http://one.example and https://127.0.0.1/private'},goal),[]);
});
test('hallucinated employees, cyclic/forward dependencies and malformed plans fail',()=>{
 for(const task of [{title:'x',assigneeId:'unknown'},{title:'x',assigneeId:'staff-1',dependsOn:[1]}]) assert.throws(()=>parseTeamPlan(JSON.stringify({tasks:[task]}),employees));
 assert.throws(()=>parseTeamPlan('bad json',employees));
});
test('conflict recovery preserves remote and local work without mutating either',()=>{
 const remote={activeWorkspaceId:'workspace-A',workspaces:[{id:'workspace-A',name:'A',data:{settings:{workspaceName:'A'},tasks:[{id:'1',output:'remote'}]}}]};
 const local=structuredClone(remote);local.workspaces[0].data.tasks[0].output='local';
 const recovered=recoverAsCopies(remote,local,'test');assert.equal(recovered.workspaces.length,2);assert.equal(recovered.workspaces[0].data.tasks[0].output,'remote');assert.equal(recovered.workspaces[1].data.tasks[0].output,'local');assert.equal(recovered.activeWorkspaceId,recovered.workspaces[1].id);assert.equal(remote.workspaces.length,1);
});
test('outputs use completed task data, token accounting supports all providers',()=>{
 assert.equal(completedOutputs({tasks:[{status:'Done',output:'actual'},{status:'Running',output:''}]}).length,1);
 assert.equal(usageTokens({input_tokens:12,output_tokens:3}),15);assert.equal(usageTokens({totalTokenCount:18}),18);assert.equal(usageTokens({total_tokens:22}),22);assert.equal(usageTokens(null),0);
});
test('output provenance distinguishes source observations, model drafts, confirmed provider receipts and unknown sources',()=>{
 assert.equal(outputEvidenceKind({evidence:{method:'Direct HTTPS HTML inspection',url:'https://example.com/',observedAt:'2026-11-06T10:00:00Z'}}),'source-observation');
 assert.equal(outputEvidenceKind({evidence:{kind:'source-synthesis',sources:[{url:'https://example.com/'}]}}),'source-synthesis');
 assert.equal(outputEvidenceKind({evidence:{kind:'model-generated',verified:false}}),'model-generated');
 assert.equal(outputEvidenceKind({evidence:{kind:'provider-receipt',confirmed:true}}),'provider-receipt');
 assert.equal(outputEvidenceKind({evidence:{kind:'provider-receipt',confirmed:false}}),'unverified');
 assert.equal(outputEvidenceKind({}), 'unverified');
});

test('typed tasks and Turkish saved plans share a capability, with per-step URL overrides', () => {
 const goal={title:"LonghornPrint.com'u incele"};
 assert.equal(resolveWebsiteAuditTarget({title:'Web sitesindeki hataları kontrol et'},goal),'https://longhornprint.com/');
 assert.equal(resolveWebsiteAuditTarget({title:'Run a website QA audit',capability:'text'},goal),'https://longhornprint.com/');
 assert.deepEqual(resolveResearchTargets({title:'Fiyatlar',capability:'source-research',sourceUrls:['https://other.example/prices']},goal),['https://other.example/prices']);
 const plan=parseTeamPlan(JSON.stringify({tasks:[{title:'Fiyatlar',capability:'source-research',searchQuery:'US banner printing companies',assigneeId:'staff-1'}]}),employees);
 assert.equal(plan.tasks[0].capability,'source-research');
 assert.equal(plan.tasks[0].searchQuery,'US banner printing companies');
});
