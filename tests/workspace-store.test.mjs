import test from 'node:test';import assert from 'node:assert/strict';import {createWorkspaceStore,mergeRunStates} from '../workspace-store.js';
function store(auth){return createWorkspaceStore({url:'https://example.invalid',publishableKey:'dummy'},{createClient:()=>({auth})});}
test('recovery and confirmation requests use the SDK with explicit redirect destinations',async()=>{
 const calls=[];const client=store({resetPasswordForEmail:async(...args)=>{calls.push(args);return {data:{}};},resend:async(...args)=>{calls.push(args);return {data:{}};},updateUser:async(...args)=>{calls.push(args);return {data:{user:{id:'test'}}};}});
 await client.resetPassword('test@example.invalid','https://studio.codlyio.com/office');await client.resendConfirmation('test@example.invalid','https://studio.codlyio.com/office');await client.updatePassword('dummy-not-real');
 assert.equal(calls[0][1].redirectTo,'https://studio.codlyio.com/office');assert.equal(calls[1][0].type,'signup');assert.equal(calls[2][0].password,'dummy-not-real');
});
test('SDK errors are surfaced and account changes cannot save another account snapshot',async()=>{
 const client=store({getUser:async()=>({data:{user:{id:'B'}}}),resetPasswordForEmail:async()=>({error:new Error('rate limited')})});
 await assert.rejects(client.saveSnapshot({},'A',1),/account changed/);await assert.rejects(client.resetPassword('test@example.invalid','https://example.invalid'),/rate limited/);
});
test('run lease methods use authenticated Supabase RPCs and preserve idempotency keys',async()=>{
 const calls=[];const auth={};const rpc=async(name,args)=>{calls.push({name,args});return {data:[{claimed:true}]};};const client=createWorkspaceStore({url:'https://example.invalid',publishableKey:'dummy'},{createClient:()=>({auth,rpc})});
 await client.claimWorkspaceRun('workspace-a','goal-a',{status:'Running'},'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
 await client.checkpointWorkspaceRun('workspace-a','goal-a','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','event-a','task.started',{taskId:'t1'},{status:'Running'});
 await client.renewWorkspaceRunLease('workspace-a','goal-a','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
 await client.releaseWorkspaceRun('workspace-a','goal-a','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','event-release');
 await client.listWorkspaceMembers('workspace-a');await client.listWorkspaceInvites('workspace-a');await client.removeWorkspaceMember('workspace-a','member-id');
 assert.deepEqual(calls.map(call=>call.name),['claim_workspace_run','checkpoint_workspace_run','renew_workspace_run_lease','release_workspace_run','list_workspace_members','list_workspace_invites','remove_workspace_member']);
 assert.equal(calls[1].args.event_key_value,'event-a');assert.equal(calls[1].args.supplied_lease_token,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
});
test('newer durable run state restores after reload without replacing a newer workspace snapshot',()=>{
 const base={goals:[{id:'goal-a',title:'Old',status:'Planned',tasks:[]}],tasks:[]};const snapshotAt='2026-11-05T10:00:00.000Z';
 const updated={id:'goal-a',title:'Work',status:'Running',tasks:[{id:'task-a',status:'Running'}]};
 const merged=mergeRunStates(base,[{run_id:'goal-a',state:updated,updated_at:'2026-11-05T10:00:01.000Z'}],snapshotAt);
 assert.equal(merged.goals[0].status,'Running');assert.equal(merged.tasks[0].id,'task-a');assert.equal(base.goals[0].status,'Planned');
 const stale=mergeRunStates(base,[{run_id:'goal-a',state:updated,updated_at:'2026-11-05T09:59:59.000Z'}],snapshotAt);
 assert.equal(stale.goals[0].status,'Planned');
});
