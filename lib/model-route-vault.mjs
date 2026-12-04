import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const fail = (message, status=503) => { throw Object.assign(new Error(message), { status }); };
const userScopedRPC = {
  list_employee_model_routes: 'list_my_employee_model_routes',
  get_employee_model_route: 'get_my_employee_model_route',
  save_employee_model_route: 'save_my_employee_model_route',
  clear_employee_model_route_key: 'clear_my_employee_model_route_key'
};

export function modelVaultCapabilities(env=process.env) {
  const encryptionReady=/^[0-9a-f]{64}$/i.test(String(env.CODLY_MODEL_KEY_ENCRYPTION_KEY || '').trim());
  const modelRouteVaultReady=Boolean(encryptionReady && env.CODLY_SUPABASE_URL && env.CODLY_SUPABASE_PUBLISHABLE_KEY);
  return {
    modelRouteVaultReady,
    backgroundRuns:Boolean(modelRouteVaultReady && (env.CODLY_QUEUE_DISPATCH === 'database' || env.CODLY_SUPABASE_SECRET_KEY && env.CRON_SECRET))
  };
}

function keyBytes(value) {
  const key=String(value||'').trim();
  if(!/^[0-9a-f]{64}$/i.test(key)) fail('Encrypted model-key storage is not configured on this server.',503);
  return Buffer.from(key,'hex');
}

function aad(workspaceId,employeeId,provider) {
  return Buffer.from(`codlyio:model-route:v1:${workspaceId}:${employeeId}:${provider}`);
}

function routeFields(row) {
  return {employeeId:row.employee_id,provider:row.provider,model:row.model,baseUrl:row.base_url};
}

export function encryptModelKey(value, encryptionKey, context) {
  const apiKey=String(value||'').trim();
  if(!apiKey) return null;
  if(apiKey.length>8000) fail('The provider key is too long.',400);
  const iv=randomBytes(12), cipher=createCipheriv('aes-256-gcm',keyBytes(encryptionKey),iv);
  cipher.setAAD(aad(context.workspaceId,context.employeeId,context.provider));
  const ciphertext=Buffer.concat([cipher.update(apiKey,'utf8'),cipher.final()]);
  return ['v1',iv.toString('hex'),cipher.getAuthTag().toString('hex'),ciphertext.toString('base64url')].join(':');
}

export function decryptModelKey(envelope, encryptionKey, context) {
  if(!envelope) return '';
  const parts=String(envelope).split(':');
  if(parts.length!==4||parts[0]!=='v1'||!/^[0-9a-f]{24}$/i.test(parts[1])||!/^[0-9a-f]{32}$/i.test(parts[2])||! /^[A-Za-z0-9_-]+$/.test(parts[3])) fail('The saved model key could not be opened. Re-enter it in the employee settings.',503);
  try {
    const decipher=createDecipheriv('aes-256-gcm',keyBytes(encryptionKey),Buffer.from(parts[1],'hex'));
    decipher.setAAD(aad(context.workspaceId,context.employeeId,context.provider));
    decipher.setAuthTag(Buffer.from(parts[2],'hex'));
    return Buffer.concat([decipher.update(Buffer.from(parts[3],'base64url')),decipher.final()]).toString('utf8');
  } catch {
    fail('The saved model key could not be opened. Re-enter it in the employee settings.',503);
  }
}

export function createModelRouteVault({ client, encryptionKey, userScoped=false }) {
  keyBytes(encryptionKey);
  if(!client?.rpc) throw new TypeError('A server Supabase client is required.');
  async function rpc(name,args) {
    if(userScoped) {
      name=userScopedRPC[name];
      delete args.actor_user_id; // The database derives the actor from the verified JWT.
    }
    const {data,error}=await client.rpc(name,args);
    if(error) {
      if(error.code==='42501') fail('Workspace access is not allowed for this model route.',403);
      fail('Model route storage is temporarily unavailable.',503);
    }
    return data;
  }
  return {
    async list(workspaceId,actorUserId) {
      const rows=await rpc('list_employee_model_routes',{target_workspace_id:workspaceId,actor_user_id:actorUserId});
      return (rows || []).map(row=>({...routeFields(row),keyConfigured:row.key_configured}));
    },
    async get(workspaceId,employeeId,actorUserId) {
      const rows=await rpc('get_employee_model_route',{target_workspace_id:workspaceId,target_employee_id:employeeId,actor_user_id:actorUserId});
      const row=Array.isArray(rows)?rows[0]:null;
      if(!row) return null;
      return {...routeFields(row),apiKey:decryptModelKey(row.encrypted_api_key,encryptionKey,{workspaceId,employeeId,provider:row.provider})};
    },
    async save(workspaceId,actorUserId,route) {
      const encryptedApiKey=encryptModelKey(route.apiKey,encryptionKey,{workspaceId,employeeId:route.employeeId,provider:route.provider});
      await rpc('save_employee_model_route',{
        target_workspace_id:workspaceId,target_employee_id:route.employeeId,target_provider:route.provider,
        target_model:route.model,target_base_url:route.baseUrl,target_encrypted_api_key:encryptedApiKey,actor_user_id:actorUserId
      });
    },
    async clearKey(workspaceId,employeeId,actorUserId) {
      return await rpc('clear_employee_model_route_key',{target_workspace_id:workspaceId,target_employee_id:employeeId,actor_user_id:actorUserId});
    }
  };
}

export function createModelRouteVaultFromEnv(env=process.env, authenticatedClient) {
  const url=String(env.CODLY_SUPABASE_URL||'').trim();
  const secret=String(env.CODLY_SUPABASE_SECRET_KEY||'').trim();
  if(!secret && authenticatedClient?.rpc) {
    return createModelRouteVault({client:authenticatedClient,encryptionKey:env.CODLY_MODEL_KEY_ENCRYPTION_KEY,userScoped:true});
  }
  if(!url||!secret) fail('Model route database access is not configured on this server.',503);
  const client=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  return createModelRouteVault({client,encryptionKey:env.CODLY_MODEL_KEY_ENCRYPTION_KEY});
}
