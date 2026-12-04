import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptModelKey, decryptModelKey, createModelRouteVault } from '../lib/model-route-vault.mjs';

const encryptionKey='a'.repeat(64);
const context={workspaceId:'workspace-alpha',employeeId:'staff-7',provider:'Anthropic'};
const route={...context,model:'claude-test',baseUrl:'https://api.anthropic.com',apiKey:'secret-provider-key'};

test('model keys encrypt and decrypt using authenticated context',()=>{
 const envelope=encryptModelKey(route.apiKey,encryptionKey,context);
 assert.notEqual(envelope,route.apiKey);
 assert.equal(decryptModelKey(envelope,encryptionKey,context),route.apiKey);
 assert.notEqual(envelope,encryptModelKey(route.apiKey,encryptionKey,context));
});

test('tampering or moving ciphertext to another workspace or employee fails closed',()=>{
 const envelope=encryptModelKey(route.apiKey,encryptionKey,context);
 const parts=envelope.split(':');parts[3]=(parts[3][0]==='A'?'B':'A')+parts[3].slice(1);
 assert.throws(()=>decryptModelKey(parts.join(':'),encryptionKey,context),/could not be opened/);
 assert.throws(()=>decryptModelKey(envelope,encryptionKey,{...context,workspaceId:'workspace-beta'}),/could not be opened/);
 assert.throws(()=>decryptModelKey(envelope,encryptionKey,{...context,employeeId:'staff-8'}),/could not be opened/);
 assert.throws(()=>decryptModelKey(envelope,encryptionKey,{...context,provider:'OpenRouter'}),/could not be opened/);
});

test('invalid key configuration and malformed envelopes are rejected',()=>{
 assert.throws(()=>encryptModelKey('secret','short',context),/not configured/);
 assert.throws(()=>decryptModelKey('v2:bad',encryptionKey,context),/could not be opened/);
 assert.equal(encryptModelKey('',encryptionKey,context),null);
});

test('route vault persists only ciphertext and returns plaintext only to server callers',async()=>{
 let stored;
 const client={rpc:async(name,args)=>{
  if(name==='save_employee_model_route'){stored=args.target_encrypted_api_key;return {data:null,error:null};}
  if(name==='get_employee_model_route')return {data:[{employee_id:route.employeeId,provider:route.provider,model:route.model,base_url:route.baseUrl,encrypted_api_key:stored}],error:null};
  if(name==='list_employee_model_routes')return {data:[{employee_id:route.employeeId,provider:route.provider,model:route.model,base_url:route.baseUrl,key_configured:Boolean(stored)}],error:null};
  return {data:null,error:null};
 }};
 const vault=createModelRouteVault({client,encryptionKey});
 await vault.save(context.workspaceId,'user-A',route);
 assert.notEqual(stored,route.apiKey);assert(!stored.includes(route.apiKey));
 const {employeeId,provider,model,baseUrl,apiKey}=route;
 assert.deepEqual(await vault.get(context.workspaceId,employeeId,'user-A'),{employeeId,provider,model,baseUrl,apiKey});
 assert.deepEqual(await vault.list(context.workspaceId,'user-A'),[{employeeId,provider,model,baseUrl,keyConfigured:true}]);
});
