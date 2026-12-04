import {createHmac, timingSafeEqual, createHash} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {authorize} from './runtime-handler.mjs';

const fail = (message,status=400) => {throw Object.assign(new Error(message),{status});};
const json = (value,status=200) => Response.json(value,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const workspaceIdPattern = /^workspace-[\w-]{1,120}$/;
const subscriptionEvents = new Set(['customer.subscription.created','customer.subscription.updated','customer.subscription.deleted','checkout.session.completed']);
const inactive = new Set(['canceled','incomplete_expired']);
const sha = value => createHash('sha256').update(value).digest('hex');

function stripeMode(env) {
  return /^(?:sk|rk)_test_/.test(env.STRIPE_SECRET_KEY || '') ? 'test' : 'live';
}
async function readText(request,limit) {
  if(Number(request.headers.get('content-length') || 0)>limit) fail('Request is too large.',413);
  if(!request.body) return '';
  const reader=request.body.getReader(), chunks=[];
  let total=0;
  try {
    while(true) {
      const {done,value}=await reader.read();
      if(done) break;
      total+=value.byteLength;
      if(total>limit) {await reader.cancel();fail('Request is too large.',413);}
      chunks.push(Buffer.from(value));
    }
  } finally {reader.releaseLock();}
  return Buffer.concat(chunks).toString('utf8');
}

export function verifyBillingEvent(raw,header,secret,now=Date.now()) {
  const parts = (header || '').split(',').map(s => s.trim().split('='));
  const stamp = parts.find(([type])=>type==='t')?.[1];
  if (!secret || !/^\d{1,12}$/.test(stamp || '') || Math.abs(now/1000-Number(stamp))>300) fail('Invalid event signature.',400);
  const digest=createHmac('sha256',secret).update(stamp+'.').update(raw).digest();
  const valid=parts.some(([type,value])=>type==='v1' && /^[a-f0-9]{64}$/i.test(value || '') && timingSafeEqual(digest,Buffer.from(value,'hex')));
  if (!valid) fail('Invalid event signature.',400);
  try{return JSON.parse(raw);}catch{fail('Malformed Stripe event.');}
}

function stripeClient(env) {
  return async (path,body,key) => {
    const response=await fetch('https://api.stripe.com/v1/'+path,{
      method:body?'POST':'GET', signal:AbortSignal.timeout(10000),
      headers:{authorization:'Bearer '+env.STRIPE_SECRET_KEY,...(key?{'Idempotency-Key':key}:{})},
      ...(body?{body:new URLSearchParams(body)}:{})
    });
    const value=await response.json().catch(()=>({}));
    if(!response.ok) fail('Stripe could not complete this request. Check your billing settings and try again.',502);
    return value;
  };
}
function storeFor(db,env) {
  return async (operation,wid,detail={},expected_attempt=null) => {
    const {data,error}=await db.rpc('studio_subscription_store',{operation,wid,detail:{...detail,billingMode:stripeMode(env)},expected_attempt,server_proof:env.CODLY_BILLING_RPC_SECRET});
    if(error) fail('The billing ledger is unavailable.',503);
    return data;
  };
}
async function liveSubscription(stripe,customer,wid) {
  if (!customer)return null;
  let cursor='';
  for (let page=0;page<10;page++) {
    const params=new URLSearchParams({customer,status:'all',limit:'100',...(cursor?{starting_after:cursor}:{})});
    const list=await stripe('subscriptions?'+params);
    const active=list.data.find(s=>!inactive.has(s.status));
    if(active) {
      if(active.metadata?.workspace_id!==wid || active.customer!==customer) fail('Verify the Stripe customer binding before continuing.',409);
      return active;
    }
    if(!list.has_more) return null;
    cursor=list.data.at(-1)?.id;
    if (!cursor)break;
  }
  fail('The subscription list could not be completely verified.',503);
}
async function getPrice(stripe,id) {
  const price=await stripe('prices/'+encodeURIComponent(id)+'?expand[]=product');
  if(!price.active || price.transform_quantity || price.type!=='recurring' || !price.product?.active || price.billing_scheme!=='per_unit' || price.recurring?.usage_type!=='licensed' || !Number.isSafeInteger(price.unit_amount) || price.unit_amount<0 || !price.currency) {
    fail('Configure an active recurring flat-rate price for Studio.',503);
  }
  // ISK and UGX retain two API decimal places even though Stripe only accepts whole major units.
  const zeroDecimal=new Set('bif clp djf gnf jpy kmf krw mga pyg rwf vnd vuv xaf xof xpf'.split(' '));
  const threeDecimal=new Set(['bhd','jod','kwd','omr','tnd']);
  const scale=threeDecimal.has(price.currency)?3:zeroDecimal.has(price.currency)?0:2;
  return {name:price.product.name,amount:price.unit_amount/10**scale,currency:price.currency.toUpperCase(),interval:price.recurring.interval,count:price.recurring.interval_count};
}
function allowedURL(value,host) {
  let url;try{url=new URL(value);}catch{fail('Stripe did not return a hosted URL.',502);}
  if(url.protocol!=='https:' || url.hostname!==host || url.username || url.password)fail('Stripe did not return a hosted URL.',502);
  return url.href;
}
async function createCheckout({stripe,store,wid,price,base,instance}) {
  let row=await store('reserve',wid,{price});
  if(!row.customer_id) {
    const customer=await stripe('customers',{'metadata[workspace_id]':wid},'codlyio-customer-'+sha(instance+'|'+wid));
    row=await store('customer',wid,{customer:customer.id});
  }
  for(let pass=0;pass<3;pass++) {
    if(await liveSubscription(stripe,row.customer_id,wid))fail('This workspace already has a subscription. Open its billing portal.',409);
    const session=row.checkout_id ? await stripe('checkout/sessions/'+encodeURIComponent(row.checkout_id)) :
      await stripe('checkout/sessions',{
        customer:row.customer_id,mode:'subscription','line_items[0][price]':row.checkout_price,'line_items[0][quantity]':'1',
        client_reference_id:wid,'metadata[workspace_id]':wid,'subscription_data[metadata][workspace_id]':wid,
        success_url:base,cancel_url:base
      },'codlyio-checkout-'+row.attempt);
    if(session.customer!==row.customer_id || session.client_reference_id!==wid || session.mode!=='subscription')fail('Stripe checkout does not match this workspace.',409);
    const recorded=await store('session',wid,{session:session.id},row.attempt);
    if(recorded.attempt!==row.attempt){row=recorded;continue;}
    if(session.status==='open' && row.checkout_price===price) return allowedURL(session.url,'checkout.stripe.com');
    if(session.status==='open')await stripe('checkout/sessions/'+encodeURIComponent(session.id)+'/expire',{});
    if(session.status==='complete' && !session.subscription)fail('Stripe is processing the previous checkout.',409);
    if(session.status==='complete') {
      const old=await stripe('subscriptions/'+encodeURIComponent(session.subscription));
      if(!inactive.has(old.status))fail('Stripe already processed this subscription. Open the billing portal.',409);
    }
    if(!['open','expired','complete'].includes(session.status))fail('Verify the previous checkout before trying again.',409);
    row=await store('rotate',wid,{price},row.attempt);
  }
  fail('Checkout changed while you were opening it. Refresh the billing page.',409);
}

export async function handleBilling(request,options={}) {
  try {
    const env=options.env || process.env, url=new URL(request.url);
    const configured=Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET && /^price_[a-zA-Z0-9]+$/.test(env.STRIPE_PRICE_ID || '') && env.CODLY_BILLING_RPC_SECRET);
    if(!['GET','POST'].includes(request.method))return json({error:'Method not allowed.'},405);
    if(url.searchParams.has('webhook')) {
      if(request.method!=='POST')return json({error:'Method not allowed.'},405);
      if(!configured)fail('Billing is not configured.',503);
      const raw=await readText(request,524288);
      const event=verifyBillingEvent(raw,request.headers.get('stripe-signature'),env.STRIPE_WEBHOOK_SECRET);
      if(event.livemode!==(stripeMode(env)==='live'))fail('The Stripe event belongs to a different billing mode.');
      if(!subscriptionEvents.has(event.type))return json({received:true});
      const obj=event.data?.object, wid=obj?.metadata?.workspace_id;
      if(!workspaceIdPattern.test(wid || ''))return json({received:true});
      if(event.type==='checkout.session.completed' && (obj.mode!=='subscription' || obj.client_reference_id!==wid))return json({received:true});
      if(!/^evt_[\w]+$/.test(event.id || '') || !/^cus_[\w]+$/.test(obj.customer || '') || !Number.isSafeInteger(event.created) || !obj.id)fail('Malformed billing receipt.');
      const store=options.store || storeFor(createClient(env.CODLY_SUPABASE_URL,env.CODLY_SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:false}}),env);
      await store('event',wid,{id:event.id,type:event.type,customer:obj.customer,object:obj.id,created:event.created});
      return json({received:true});
    }
    const raw=request.method==='POST'?await readText(request,8192):'';
    let body;try{body=JSON.parse(raw || '{}');}catch{fail('Invalid request.');}
    const wid=body.workspaceId || url.searchParams.get('workspaceId');
    if(typeof wid!=='string' || !workspaceIdPattern.test(wid))fail('Choose a workspace.');
    const owner=await (options.authorize || authorize)(request,wid,false);
    if(owner.is_anonymous || owner.workspaceRole!=='owner' || owner.workspaceOwnerId!==owner.id)fail('Only the workspace owner can manage billing.',403);
    if(!configured) {if(request.method==='GET')return json({enabled:false});fail('Workspace subscriptions are not enabled.',503);}
    const store=options.store || storeFor(owner.db,env), stripe=options.stripe || stripeClient(env);
    // These canonical return URLs are server-owned; user-controlled headers and request bodies never select the destination.
    const target=new URL('/',env.CODLY_APP_URL || 'https://studio.codlyio.com');
    target.searchParams.set('settings','plan'); target.searchParams.set('workspace',wid);
    const returnUrl=target.href;
    if(request.method==='GET') {
      const row=await store('read',wid);
      const subscription=await liveSubscription(stripe,row?.customer_id,wid);
      return json({enabled:true,price:await getPrice(stripe,env.STRIPE_PRICE_ID),status:subscription?.status || null,portal:Boolean(row?.customer_id)});
    }
    if(body.operation==='portal') {
      const row=await store('read',wid);
      if(!row?.customer_id)fail('This workspace has no billing customer yet.',409);
      const session=await stripe('billing_portal/sessions',{customer:row.customer_id,return_url:returnUrl});
      return json({url:allowedURL(session.url,'billing.stripe.com')});
    }
    if(body.operation!=='checkout')fail('Choose a billing operation.');
    await getPrice(stripe,env.STRIPE_PRICE_ID);
    return json({url:await createCheckout({stripe,store,wid,price:env.STRIPE_PRICE_ID,base:returnUrl,instance:env.CODLY_SUPABASE_URL || target.origin})});
  } catch(error) {return json({error:error.status?error.message:'Billing is temporarily unavailable.'},error.status||503);}
}
