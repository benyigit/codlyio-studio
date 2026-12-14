import { callModel } from './model-runtime.mjs';

const endpoint = 'https://api.openai.com/v1/responses';
const unsupported = 'This workspace has a USD ceiling. Choose direct OpenAI GPT-5.5, GPT-5.4 mini or GPT-5.4 nano, or a model on this device. This route has no verified ceiling.';
const fail = (message, status = 409) => { throw Object.assign(new Error(message), { status }); };

// Standard, global text pricing in billionths of a US dollar per token (2026-12-04).
// https://developers.openai.com/api/docs/models/ for each exact published snapshot.
const prices = new Map();
for (const [alias,date,input,cached,output] of [
  ['gpt-5.5','2026-04-23',5000,500,30000],
  ['gpt-5.4-mini','2026-03-17',750,75,4500],
  ['gpt-5.4-nano','2026-03-17',200,20,1250]
]) {
  const model = alias+'-'+date;
  const price = {model,input,cached,output};
  prices.set(alias,price);
  prices.set(model,price);
}

const hasCeiling = budgets => ['daily','weekly','action'].some(key => budgets && Object.hasOwn(budgets,key));

async function reserve(context,settings,quote = {}) {
  const secret = (settings.env || process.env).CODLY_BUDGET_RPC_SECRET;
  if (!secret || !context.db?.rpc) {
    if (hasCeiling(context.budgets)) fail('A USD ceiling is enabled and the budget ledger is unavailable. No paid request was started.');
    if ((settings.env || process.env).VERCEL_ENV === 'production') fail('The workspace budget ledger is unavailable.',503);
    return {mode:'unlimited'};
  }
  const args = rpcScope(context,secret);
  const {data,error} = await context.db.rpc('reserve_workspace_model_budget',{...args,...quote});
  if (error || !['quote','reserved','unlimited','denied'].includes(data?.mode)) fail('The workspace budget could not be checked.',503);
  if (data.mode === 'denied') fail('The remaining workspace USD limit is too low for this request.');
  return data;
}

function rpcScope(context,secret) {
  const scope = {target_workspace_id:context.workspaceId,server_proof:secret};
  if (context.runId) Object.assign(scope,{target_run_id:context.runId,worker_actor:context.actorId,worker_lease:context.leaseToken});
  return scope;
}

export async function checkExternalBudget(context,settings={}) {
  if ((await reserve(context,settings)).mode!=='unlimited') fail('This workspace has a USD ceiling. Connected-app execution is paused because the external provider cannot guarantee a spending limit.');
}

function isLoopbackInference(route,local) {
  if (!local || !['LM Studio','Ollama'].includes(route.provider)) return false;
  const url = new URL(route.baseUrl);
  return ['http:','https:'].includes(url.protocol) && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)
    && /^\/(v1\/?)?$/.test(url.pathname) && !url.search && !url.hash && !url.username && !url.password;
}

function pricedRoute(route) {
  if (route.provider !== 'OpenAI-compatible' || !route.apiKey || !['https://api.openai.com','https://api.openai.com/v1'].includes(route.baseUrl.replace(/\/$/,''))) return null;
  return prices.get(route.model);
}
const tokenCount = value => Number.isSafeInteger(value) && value>=0;

async function providerRequest(fetcher,url,route,body) {
  const response=await fetcher(url,{
    method:'POST',headers:{authorization:'Bearer '+route.apiKey,'content-type':'application/json'},
    body:JSON.stringify(body),redirect:'error',signal:route.signal
  });
  if (!response.ok) fail('OpenAI could not complete the budgeted request. Check model access, key, or rate limits.',502);
  return response.json();
}

export async function budgetedModelCall(context,route,messages,settings={}) {
  const call=settings.call || callModel;
  if (isLoopbackInference(route,settings.local)) return call(route,messages);
  const admission=await reserve(context,settings);
  if (admission.mode==='unlimited') return call(route,messages);
  const price=pricedRoute(route);
  if (!price) fail(unsupported);
  const fetcher=settings.fetcher || fetch;
  const input={model:price.model,input:messages};
  const count=await providerRequest(fetcher,endpoint+'/input_tokens',route,input);
  if (!tokenCount(count.input_tokens) || count.input_tokens>200000) fail('The input could not be priced within the standard context tier.');
  const reserved=await reserve(context,settings,{
    input_micros:Math.ceil(count.input_tokens*price.input/1000),output_nanos:price.output,requested_tokens:4096
  });
  if (reserved.mode==='unlimited') return call(route,messages);
  if (reserved.mode!=='reserved' || !reserved.id || !Number.isInteger(reserved.maxOutputTokens) || reserved.maxOutputTokens<16 || reserved.maxOutputTokens>4096) fail('The workspace could not reserve this model request.',503);

  // From dispatch until verified settlement the full amount counts against every limit.
  const result=await providerRequest(fetcher,endpoint,route,{...input,store:false,service_tier:'default',max_output_tokens:reserved.maxOutputTokens});
  const usage=result.usage;
  const cached=usage?.input_tokens_details?.cached_tokens ?? 0;
  let costMicros=null;
  if (result.model===price.model && result.service_tier==='default' && tokenCount(usage?.input_tokens) && usage.input_tokens===count.input_tokens
    && tokenCount(usage.output_tokens) && usage.output_tokens<=reserved.maxOutputTokens && tokenCount(cached) && cached<=count.input_tokens) {
    const micros=Math.ceil(((usage.input_tokens-cached)*price.input+cached*price.cached+usage.output_tokens*price.output)/1000);
    costMicros=micros;
    const args=rpcScope(context,(settings.env || process.env).CODLY_BUDGET_RPC_SECRET);
    // If persistence fails the ledger continues counting the full reservation.
    try { await context.db.rpc('settle_workspace_model_budget',{...args,reservation_id:reserved.id,used_micros:micros}); } catch {}
  }
  const text=(result.output || []).flatMap(item=>item.content || []).filter(part=>part.type==='output_text').map(part=>part.text).join('');
  if (!text.trim()) fail('OpenAI returned no text within the output-token limit.',422);
  return {text,usage,costMicros};
}
