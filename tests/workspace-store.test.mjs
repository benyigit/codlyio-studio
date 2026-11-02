import test from 'node:test';import assert from 'node:assert/strict';import {createWorkspaceStore} from '../workspace-store.js';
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
