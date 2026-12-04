import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {handleBilling,verifyBillingEvent} from '../lib/billing-handler.mjs';

const wid='workspace-example',ownerId='138e2f9d-7858-4a22-92bb-b55715e545f5';
const env={STRIPE_SECRET_KEY:'sk_test_example',STRIPE_WEBHOOK_SECRET:'whsec_fixture',STRIPE_PRICE_ID:'price_ABC',CODLY_BILLING_RPC_SECRET:'test-only',CODLY_APP_URL:'https://studio.example.invalid'};
const owner={id:ownerId,workspaceOwnerId:ownerId,workspaceRole:'owner'};
const url='https://studio.example.invalid/api/billing';
function req(op,extra={}) {
  return op?new Request(url,{method:'POST',body:JSON.stringify({workspaceId:wid,operation:op,...extra})}):new Request(url+'?workspaceId='+wid);
}
function fixture() {
  let row=null,sub=null,seq=0;
  const requests=[],byKey=new Map(),sessions=new Map();
  async function store(op,id,data,old) {
    assert.equal(id,wid);
    if(op==='reserve' && !row)row={attempt:'one',workspace_id:id,checkout_price:data.price};
    if(op==='customer')row.customer_id ||= data.customer;
    if(op==='session' && row.attempt===old)row.checkout_id ||= data.session;
    if(op==='rotate' && row.attempt===old)row={...row,attempt:'next-'+ ++seq,checkout_id:null,checkout_price:data.price};
    return structuredClone(row);
  }
  async function stripe(path,body,key) {
    requests.push({path,body,key});
    if(key && byKey.has(key))return byKey.get(key);
    let response;
    if(path.startsWith('prices/'))return {type:'recurring',active:true,billing_scheme:'per_unit',unit_amount:1234,currency:'usd',recurring:{interval:'month',interval_count:1,usage_type:'licensed'},product:{name:'Merchant plan',active:true}};
    if(path.startsWith('subscriptions?'))return {data:sub?[sub]:[],has_more:false};
    if(path==='customers')response={id:'cus_example'};
    else if(path==='checkout/sessions'){
      const id='cs_'+ ++seq;
      response={id,status:'open',mode:'subscription',url:'https://checkout.stripe.com/pay/'+id,customer:body.customer,client_reference_id:body.client_reference_id};
      sessions.set(id,response);
    } else if(path.startsWith('checkout/sessions/'))return sessions.get(path.split('/')[2]);
    else if(path==='billing_portal/sessions')return {url:'https://billing.stripe.com/session/test'};
    else throw Error(path);
    if(key)byKey.set(key,response);return response;
  }
  return {requests,sessions,setSub(s){sub=s;},options:{env,store,stripe,authorize:async()=>owner}};
}

test('owners see the merchant price; checkout/portal derive every identifier and return location on the server',async()=>{
  const f=fixture(), call=r=>handleBilling(r,f.options);
  const view=await (await call(req())).json();
  assert.deepEqual(view.price,{name:'Merchant plan',amount:12.34,currency:'USD',interval:'month',count:1});
  assert.equal(view.portal,false);
  const first=await call(req('checkout',{customer:'cus_foreign',price:'price_attacker',return_url:'https://foreign.invalid'}));
  const second=await call(req('checkout'));
  assert.deepEqual(await first.json(),await second.json());
  const checkouts=f.requests.filter(r=>r.path==='checkout/sessions');
  assert.equal(checkouts.length,1);const params=checkouts[0].body;
  assert.equal(params.customer,'cus_example');assert.equal(params['line_items[0][price]'],'price_ABC');
  assert.equal(params['subscription_data[metadata][workspace_id]'],wid);
  assert.match(params.success_url,/^https:\/\/studio\.example\.invalid\/\?settings=plan&workspace=workspace-example$/);
  f.setSub({id:'sub_work',customer:'cus_example',status:'past_due',metadata:{workspace_id:wid}});
  assert.equal((await call(req('checkout'))).status,409);
  assert.equal((await (await call(req())).json()).status,'past_due');
  const portal=await (await call(req('portal',{customer:'cus_foreign'}))).json();
  assert.match(portal.url,/^https:\/\/billing.stripe.com\//);
  assert.equal(f.requests.at(-1).body.customer,'cus_example');
});

test('disabled billing preserves BYOK and anonymous and non-owner workspace accounts cannot read or start billing',async()=>{
  const f=fixture();
  for(const who of [{...owner,workspaceRole:'admin'},{...owner,is_anonymous:true},{...owner,workspaceOwnerId:'someone-else'}]) {
    for (const op of [null,'checkout','portal'])assert.equal((await handleBilling(req(op),{...f.options,authorize:async()=>who})).status,403);
  }
  assert.equal(f.requests.length,0);
  assert.deepEqual(await (await handleBilling(req(),{...f.options,env:{}})).json(),{enabled:false});
  assert.equal((await handleBilling(req('checkout'),{...f.options,env:{}})).status,503);
  assert.equal((await handleBilling(req('portal'),f.options)).status,409);
});

test('expired sessions can be replaced; an unknown tenant subscription cannot be reused for checkout',async()=>{
  const f=fixture(), call=r=>handleBilling(r,f.options);
  const first=await (await call(req('checkout'))).json();f.sessions.values().next().value.status='expired';
  const second=await (await call(req('checkout'))).json();assert.notEqual(first.url,second.url);
  f.setSub({id:'sub_foreign',customer:'cus_example',status:'active',metadata:{workspace_id:'workspace-other'}});
  assert.equal((await call(req('checkout'))).status,409);
});

test('Stripe webhooks verify the exact body and recent timestamp before touching the receipt store',async()=>{
  const now=Math.floor(Date.now()/1000),raw=JSON.stringify({id:'evt_1',livemode:false,created:now,type:'checkout.session.completed',data:{object:{id:'cs_one',mode:'subscription',client_reference_id:wid,customer:'cus_example',metadata:{workspace_id:wid}}}});
  const sig=timestamp=>'t='+timestamp+',v1='+createHmac('sha256',env.STRIPE_WEBHOOK_SECRET).update(timestamp+'.'+raw).digest('hex');
  let count=0;
  const run=(body,header)=>handleBilling(new Request(url+'?webhook=1',{method:'POST',body,headers:{'stripe-signature':header}}),{env,store:async(op,workspace,detail)=>{assert.equal(op,'event');assert.equal(workspace,wid);assert.equal(detail.customer,'cus_example');count++;}});
  assert.throws(()=>verifyBillingEvent(raw,sig(now-600),env.STRIPE_WEBHOOK_SECRET));
  assert.equal((await run(raw+' ',sig(now))).status,400);
  assert.equal((await run(raw,sig(now))).status,200);assert.equal(count,1);
});

test('database restricts customer bindings to the owner and scoped proof; duplicated or foreign receipts never apply',async()=>{
  const db=new PGlite();
  try {
    await db.exec("create schema auth; create role anon; create role authenticated; create function auth.uid() returns uuid language sql as $$select nullif(current_setting('user.id',true),'')::uuid$$; create table public.workspaces(id text primary key, owner_user_id uuid not null);");
    await db.exec(await readFile(new URL('../supabase/migrations/20261204023259_studio_subscription_accounts.sql',import.meta.url),'utf8'));
    await db.query('insert into public.workspaces values($1,$2)',[wid,ownerId]);
    await db.query("insert into private.studio_subscription_runtime values(true,encode(sha256(convert_to($1,'UTF8')),'hex'))",[env.CODLY_BILLING_RPC_SECRET]);
    const call=async(op,v={},token=env.CODLY_BILLING_RPC_SECRET,attempt=null)=>(await db.query('select public.studio_subscription_store($1,$2,$3,$4,$5) as r',[op,wid,token,JSON.stringify({billingMode:'test',...v}),attempt])).rows[0].r;
    await db.exec('set role authenticated');
    await assert.rejects(call('reserve',{price:'price_A'}));
    await db.query("select set_config('user.id',$1,false)",[ownerId]);
    await assert.rejects(call('read',{},'wrong'));
    const start=await call('reserve',{price:'price_A'});
    await call('customer',{customer:'cus_a'});
    assert.equal(await call('read',{billingMode:'live'}),null);
    await call('reserve',{billingMode:'live',price:'price_live'});
    await call('customer',{billingMode:'live',customer:'cus_live'});
    assert.equal((await call('read',{billingMode:'live'})).customer_id,'cus_live');
    const locked=await call('customer',{customer:'cus_other'});assert.equal(locked.customer_id,'cus_a');
    const newRow=await call('rotate',{price:'price_B'},env.CODLY_BILLING_RPC_SECRET,start.attempt);
    const stale=await call('session',{session:'cs_old'},env.CODLY_BILLING_RPC_SECRET,start.attempt);
    assert.notEqual(start.attempt,newRow.attempt);assert.equal(stale.checkout_id,null);
    await db.exec("reset role; select set_config('user.id','',false); set role anon");
    await assert.rejects(call('read'));
    const event={id:'evt_one',customer:'cus_a',object:'sub_a',type:'customer.subscription.updated',created:5};
    await call('event',event);await call('event',event);await call('event',{...event,id:'evt_foreign',customer:'cus_foreign'});
    await assert.rejects(db.query('select * from private.studio_subscription_events'));
    await db.exec('reset role');
    assert.equal((await db.query('select count(*)::int as n from private.studio_subscription_events')).rows[0].n,1);
  } finally {await db.close();}
});
