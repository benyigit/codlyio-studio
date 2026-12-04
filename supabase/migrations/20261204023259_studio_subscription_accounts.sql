create schema if not exists private;
create table private.studio_subscription_runtime (
  singleton boolean primary key default true check(singleton),
  proof_hash text not null check(proof_hash ~ '^[a-f0-9]{64}$')
);
create table private.studio_subscription_accounts (
  workspace_id text not null references public.workspaces(id) on delete cascade,
  billing_mode text not null check(billing_mode in ('test','live')),
  customer_id text unique,
  checkout_id text unique,
  checkout_price text not null,
  attempt uuid not null default gen_random_uuid(),
  primary key(workspace_id,billing_mode)
);
create table private.studio_subscription_events (
  event_id text primary key,
  workspace_id text not null references public.workspaces(id) on delete cascade,
  billing_mode text not null check(billing_mode in ('test','live')),
  event_type text not null,
  object_id text not null,
  provider_created bigint not null
);
revoke all on private.studio_subscription_runtime, private.studio_subscription_accounts, private.studio_subscription_events from public, anon, authenticated;

-- Only the scoped backend can link a Stripe customer. Clients cannot supply a workspace's customer or price.
create function public.studio_subscription_store(operation text, wid text, server_proof text, detail jsonb default '{}', expected_attempt uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare account private.studio_subscription_accounts; requested_mode text := detail->>'billingMode';
begin
  if server_proof is null or not exists(select from private.studio_subscription_runtime
    where singleton and proof_hash=encode(sha256(convert_to(server_proof,'UTF8')),'hex'))
    then raise insufficient_privilege; end if;
  if requested_mode is null or requested_mode not in ('test','live') then raise exception 'Invalid billing mode'; end if;
  if operation='event' then
    -- Webhooks have no interactive user and can only append receipts for an existing customer binding.
    insert into private.studio_subscription_events(event_id,workspace_id,billing_mode,event_type,object_id,provider_created)
      select detail->>'id',wid,requested_mode,detail->>'type',detail->>'object',(detail->>'created')::bigint
      from private.studio_subscription_accounts a where a.workspace_id=wid and a.billing_mode=requested_mode and a.customer_id=detail->>'customer'
      on conflict(event_id) do nothing;
    return '{}'::jsonb;
  end if;
  if auth.uid() is null or not exists(select from public.workspaces w where w.id=wid and w.owner_user_id=auth.uid())
    then raise insufficient_privilege; end if;
  if operation='reserve' then
    insert into private.studio_subscription_accounts(workspace_id,billing_mode,checkout_price) values(wid,requested_mode,detail->>'price')
      on conflict(workspace_id,billing_mode) do nothing;
  elsif operation='customer' then
    update private.studio_subscription_accounts set customer_id=detail->>'customer'
      where workspace_id=wid and billing_mode=requested_mode and customer_id is null;
  elsif operation='session' then
    update private.studio_subscription_accounts set checkout_id=detail->>'session'
      where workspace_id=wid and billing_mode=requested_mode and attempt=expected_attempt and checkout_id is null;
  elsif operation='rotate' then
    update private.studio_subscription_accounts set attempt=gen_random_uuid(), checkout_id=null,checkout_price=detail->>'price'
      where workspace_id=wid and billing_mode=requested_mode and attempt=expected_attempt;
  elsif operation<>'read' then raise exception 'Invalid billing operation'; end if;
  select * into account from private.studio_subscription_accounts where workspace_id=wid and billing_mode=requested_mode;
  if not found then return null; end if;
  return to_jsonb(account);
end $$;
revoke all on function public.studio_subscription_store(text,text,text,jsonb,uuid) from public;
grant execute on function public.studio_subscription_store(text,text,text,jsonb,uuid) to anon, authenticated;
