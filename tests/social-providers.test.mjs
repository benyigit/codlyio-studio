import test from 'node:test';
import assert from 'node:assert/strict';
import {getSocialLoginProviders} from '../workspace-store.js';

const config={supabaseUrl:'https://project.supabase.co',supabasePublishableKey:'publishable'};
test('social login shows only supported providers enabled by the public Supabase settings',async()=>{
 const result=await getSocialLoginProviders(config,async (url,options)=>{
  assert.equal(url.toString(),'https://project.supabase.co/auth/v1/settings');
  assert.deepEqual(options.headers,{apikey:'publishable'});
  return Response.json({external:{google:false,github:true,apple:true,twitter:true,email:true}});
 });
 assert.deepEqual(result,['apple','github']);
});
test('email form can render when Auth settings are unavailable or contain no social providers',async()=>{
 for(const fetcher of [async()=>Response.json({external:{email:true}}),async()=>new Response(null,{status:503}),async()=>{throw new Error('offline');}]){
  assert.deepEqual(await getSocialLoginProviders(config,fetcher),[]);
 }
});
