import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';

const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';
const migration=()=>readFile(new URL('../supabase/migrations/20261105194202_workspace_memberships.sql',import.meta.url),'utf8');
const runLedger=()=>readFile(new URL('../supabase/migrations/20261105194310_workspace_run_ledger.sql',import.meta.url),'utf8');
const backgroundQueue=()=>readFile(new URL('../supabase/migrations/20261106230000_background_run_queue.sql',import.meta.url),'utf8');
const backgroundOwnerGuard=()=>readFile(new URL('../supabase/migrations/20261107090000_background_run_owner_guard.sql',import.meta.url),'utf8');
const memberManagement=()=>readFile(new URL('../supabase/migrations/20261105194330_workspace_member_management.sql',import.meta.url),'utf8');
const memberRemovalFix=()=>readFile(new URL('../supabase/migrations/20261105222118_reject_nonmember_workspace_removal.sql',import.meta.url),'utf8');
const secureSnapshotWrites=()=>readFile(new URL('../supabase/migrations/20261105204720_secure_workspace_snapshot_writes.sql',import.meta.url),'utf8');

test('workspace snapshot writes enforce membership, role boundaries, secrets, and revision checks',async()=>{
 const db=new PGlite();
 try {
  await db.exec(`create schema auth; create role anon; create role authenticated; create role service_role bypassrls; grant usage on schema public,auth to authenticated;
   create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz); insert into auth.users values('${A}','owner@example.test',now()),('${B}','member@example.test',now());
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)$$;
   create table public.workspace_snapshots(user_id uuid primary key references auth.users(id),data jsonb not null,revision bigint not null default 1,updated_at timestamptz not null default now());
   insert into public.workspace_snapshots(user_id,data) values('${A}','{"workspaces":[{"id":"workspace-a","name":"A","data":{"tasks":[],"employees":[{"id":"dev"}],"settings":{"theme":"dark"},"workspaceProfile":{"name":"Acme"}}}]}');
   create table public.external_actions(id uuid primary key,user_id uuid not null references auth.users(id),workspace_id text not null,run_id text not null,employee_id text not null,status text not null default 'preparing',proposal jsonb not null,signature text not null,result jsonb,error text,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
   alter table public.external_actions enable row level security; grant select,insert,update on public.external_actions to authenticated;`);
  await db.exec(await migration());
  await db.exec(await secureSnapshotWrites());
  const workspace=(await db.query("select id from public.workspaces where owner_user_id=$1",[A])).rows[0].id;
  await db.query('insert into public.workspace_members(workspace_id,user_id,role) values($1,$2,$3)',[workspace,B,'member']);
  await db.exec(`set role authenticated; set request.jwt.claim.sub='${A}';`);
  let data={tasks:[{id:'task-1'}],employees:[{id:'dev'}],settings:{theme:'dark'},workspaceProfile:{name:'Acme'}};
  assert.equal((await db.query('select public.save_workspace_snapshot($1,$2,$3)',[workspace,1,data])).rows[0].save_workspace_snapshot,2);
  await db.exec(`set request.jwt.claim.sub='${B}';`);
  data={...data,tasks:[{id:'task-2'}]};
  assert.equal((await db.query('select public.save_workspace_snapshot($1,$2,$3)',[workspace,2,data])).rows[0].save_workspace_snapshot,3);
  await assert.rejects(db.query('update public.workspace_snapshots set revision=4 where workspace_id=$1',[workspace]),/permission denied/i);
  await assert.rejects(db.query('select public.save_workspace_snapshot($1,$2,$3)',[workspace,2,data]),/Workspace changed/i);
  await assert.rejects(db.query('select public.save_workspace_snapshot($1,$2,$3)',[workspace,3,{...data,employees:[{id:'changed'}]}]),/Only workspace managers/i);
  await assert.rejects(db.query('select public.save_workspace_snapshot($1,$2,$3)',[workspace,3,{...data,settings:{api_key:'never-save'}}]),/Credentials cannot be stored/i);
  await db.exec(`reset role; update public.workspace_members set role='admin' where workspace_id='${workspace}' and user_id='${B}'; set role authenticated;`);
  assert.equal((await db.query('select public.save_workspace_snapshot($1,$2,$3)',[workspace,3,{...data,settings:{theme:'light'}}])).rows[0].save_workspace_snapshot,4);
  await db.exec("set request.jwt.claim.sub='33333333-3333-4333-8333-333333333333';");
  await assert.rejects(db.query('select public.save_workspace_snapshot($1,$2,$3)',[workspace,4,data]),/Workspace membership required/i);
 } finally { await db.close(); }
});

test('workspace migration preserves per-account data and isolates legacy ID collisions',async()=>{
 const db=new PGlite();
 try {
  await db.exec(`create schema auth; create role anon; create role authenticated; grant usage on schema public,auth to authenticated;
   create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz); insert into auth.users values('${A}','owner@example.test',now()),('${B}','teammate@example.test',now());
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)$$;
   create table public.workspace_snapshots(user_id uuid primary key references auth.users(id),data jsonb not null,revision bigint not null default 1,updated_at timestamptz not null default now());
   insert into public.workspace_snapshots(user_id,data) values
    ('${A}','{"workspaces":[{"id":"workspace-default","name":"A Main","data":{"secret":"A","tasks":[1]}},{"id":"workspace-a","name":"A Other","data":{"secret":"A2"}}],"activeWorkspaceId":"workspace-default"}'),
    ('${B}','{"workspaces":[{"id":"workspace-default","name":"B Main","data":{"secret":"B"}}],"activeWorkspaceId":"workspace-default"}');
   create table public.external_actions(id uuid primary key,user_id uuid not null references auth.users(id),workspace_id text not null,run_id text not null,employee_id text not null,status text not null default 'preparing',proposal jsonb not null,signature text not null,result jsonb,error text,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
   alter table public.external_actions enable row level security; grant select,insert,update on public.external_actions to authenticated;
   insert into public.external_actions(id,user_id,workspace_id,run_id,employee_id,proposal,signature) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','${A}','workspace-default','run-a','staff-1','{}','test');`);
  await db.exec(await migration());
  const rows=(await db.query('select w.id,w.legacy_id,w.name,s.data from public.workspaces w join public.workspace_snapshots s on s.workspace_id=w.id order by w.owner_user_id,w.name')).rows;
  assert.equal(rows.length,3);
  assert.equal(new Set(rows.map(x=>x.id)).size,3);
  assert.deepEqual(rows.map(x=>x.data.secret).sort(),['A','A2','B']);
  const action=(await db.query("select workspace_id from public.external_actions where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'")).rows[0];
  assert.equal(action.workspace_id,rows.find(x=>x.name==='A Main').id);
  await db.exec(`set role authenticated; set request.jwt.claim.sub='${A}';`);
  assert.equal((await db.query('select * from public.workspace_snapshots')).rows.length,2);
  await db.exec(`set request.jwt.claim.sub='${B}';`);
  assert.equal((await db.query('select * from public.workspace_snapshots')).rows.length,1);
  assert.equal((await db.query("select * from public.workspace_snapshots where data->>'secret'='A'")).rows.length,0);
  await db.query("insert into public.workspaces(id,owner_user_id,legacy_id,composio_scope_id,name) values('workspace-new',$1,'workspace-new','workspace-new','New space')",[B]);
  assert.equal((await db.query("select role from public.workspace_members where workspace_id='workspace-new' and user_id=$1",[B])).rows[0].role,'owner');
  await assert.rejects(db.query("update public.workspaces set owner_user_id=$1 where id='workspace-new'",[A]),/permission denied/i);
 } finally { await db.close(); }
});

test('workspace invitations are email-bound, expiring and create the assigned membership role',async()=>{
 const db=new PGlite();
 try {
  await db.exec(`create schema auth; create role anon; create role authenticated; grant usage on schema public,auth to authenticated;
   create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz); insert into auth.users values('${A}','owner@example.test',now()),('${B}','teammate@example.test',now());
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)$$;
   create table public.workspace_snapshots(user_id uuid primary key references auth.users(id),data jsonb not null,revision bigint not null default 1,updated_at timestamptz not null default now());
   insert into public.workspace_snapshots(user_id,data) values('${A}','{"workspaces":[{"id":"workspace-a","name":"A","data":{}}]}');
   create table public.external_actions(id uuid primary key,user_id uuid not null references auth.users(id),workspace_id text not null,run_id text not null,employee_id text not null,status text not null default 'preparing',proposal jsonb not null,signature text not null,result jsonb,error text,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
   alter table public.external_actions enable row level security; grant select,insert,update on public.external_actions to authenticated;`);
  await db.exec(await migration());
  const workspace=(await db.query("select id from public.workspaces where owner_user_id=$1",[A])).rows[0].id;
  const token='invite-token-for-test';
  const hash=createHash('sha256').update(token).digest('hex');
  await db.exec(`set role authenticated; set request.jwt.claim.sub='${A}'; set request.jwt.claims='{"email":"owner@example.test","email_confirmed_at":"2026-01-01T00:00:00Z"}';`);
  await db.query('select * from public.create_workspace_invite($1,$2,$3,$4)',[workspace,'teammate@example.test','member',hash]);
  await db.exec(`reset role; update auth.users set email='wrong@example.test' where id='${B}'; set role authenticated; set request.jwt.claim.sub='${B}';`);
  await assert.rejects(db.query('select * from public.accept_workspace_invite($1)',[hash]),/invalid, expired, or belongs/i);
  await db.exec(`reset role; update auth.users set email='teammate@example.test' where id='${B}'; set role authenticated; set request.jwt.claim.sub='${B}';`);
  const accepted=await db.query('select * from public.accept_workspace_invite($1)',[hash]);
  assert.equal(accepted.rows[0].workspace_id,workspace);
  assert.equal(accepted.rows[0].member_role,'member');
  assert.equal((await db.query('select role from public.workspace_members where workspace_id=$1 and user_id=$2',[workspace,B])).rows[0].role,'member');
  await assert.rejects(db.query('select * from public.accept_workspace_invite($1)',[hash]),/invalid, expired, or belongs/i);
 } finally { await db.close(); }
});

test('run ledger grants one renewable lease, records idempotent events and enforces membership',async()=>{
 const db=new PGlite();
 try {
  await db.exec(`create schema auth; create role anon; create role authenticated; create role service_role bypassrls; grant usage on schema public,auth to authenticated;
   create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz); insert into auth.users values('${A}','owner@example.test',now()),('${B}','member@example.test',now()),('33333333-3333-4333-8333-333333333333','outsider@example.test',now());
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)$$;
   create table public.workspace_snapshots(user_id uuid primary key references auth.users(id),data jsonb not null,revision bigint not null default 1,updated_at timestamptz not null default now());
   insert into public.workspace_snapshots(user_id,data) values('${A}','{"workspaces":[{"id":"workspace-a","name":"A","data":{}}]}');
   create table public.external_actions(id uuid primary key,user_id uuid not null references auth.users(id),workspace_id text not null,run_id text not null,employee_id text not null,status text not null default 'preparing',proposal jsonb not null,signature text not null,result jsonb,error text,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
   alter table public.external_actions enable row level security; grant select,insert,update on public.external_actions to authenticated;`);
  await db.exec(await migration());
  await db.exec(await runLedger());
  await db.exec(await backgroundQueue());
  await db.exec(await backgroundOwnerGuard());
  await db.exec(await memberManagement());
  const workspace=(await db.query("select id from public.workspaces where owner_user_id=$1",[A])).rows[0].id;
  await db.query('insert into public.workspace_members(workspace_id,user_id,role) values($1,$2,$3)',[workspace,B,'member']);
  const tokenA='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',tokenB='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',outsider='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  await db.exec(`set role authenticated; set request.jwt.claim.sub='33333333-3333-4333-8333-333333333333';`);
  assert.equal((await db.query('select public.remove_workspace_member($1,$2)',[workspace,B])).rows[0].remove_workspace_member,true);
  await db.exec('reset role;');
  assert.equal((await db.query('select * from public.workspace_members where workspace_id=$1 and user_id=$2',[workspace,B])).rows.length,0,'the pre-fix function reproduces the nonmember removal bug');
  await db.query('insert into public.workspace_members(workspace_id,user_id,role) values($1,$2,$3)',[workspace,B,'member']);
  await db.exec(await memberRemovalFix());
  await db.exec(`set role authenticated; set request.jwt.claim.sub='${A}';`);
  assert.equal((await db.query('select * from public.list_workspace_members($1)',[workspace])).rows.length,2);
  assert.equal((await db.query('select * from public.list_workspace_invites($1)',[workspace])).rows.length,0);
  await db.exec("set request.jwt.claim.sub='';");
  await assert.rejects(db.query('select public.remove_workspace_member($1,$2)',[workspace,B]),/Authentication required/i);
  await db.exec(`set request.jwt.claim.sub='${A}';`);
  const inviteHash='d'.repeat(64);
  await db.query('select * from public.create_workspace_invite($1,$2,$3,$4)',[workspace,'new@example.test','member',inviteHash]);
  assert.equal((await db.query('select * from public.list_workspace_invites($1)',[workspace])).rows.length,1);
  await assert.rejects(db.query('select * from public.create_workspace_invite($1,$2,$3,$4)',[workspace,'member@example.test','member','f'.repeat(64)]),/already a workspace member/i);
  const claimed=await db.query('select * from public.claim_workspace_run($1,$2,$3,$4)',[workspace,'goal-1',{id:'goal-1',status:'Running',tasks:[]},tokenA]);
  assert.equal(claimed.rows[0].claimed,true);
  const renewed=await db.query('select public.renew_workspace_run_lease($1,$2,$3)',[workspace,'goal-1',tokenA]);
  assert.ok(new Date(renewed.rows[0].renew_workspace_run_lease).getTime()>Date.now());
  const busy=await db.query('select * from public.claim_workspace_run($1,$2,$3,$4)',[workspace,'goal-1',{id:'goal-1',status:'Running',tasks:[]},tokenB]);
  assert.equal(busy.rows[0].claimed,false);
  const initial={id:'goal-bg',title:'Background task',status:'Running',tasks:[{id:'task-bg',status:'Planned'}]};
  assert.equal((await db.query('select public.enqueue_workspace_background_run($1,$2,$3,$4)',[workspace,'goal-bg',initial,A])).rows[0].enqueue_workspace_background_run,true);
  await db.exec(`set request.jwt.claim.sub='${B}';`);
  await assert.rejects(db.query('select public.enqueue_workspace_background_run($1,$2,$3,$4)',[workspace,'goal-bg',{...initial,title:'Hijacked run'},B]),/Only the run creator/i);
  await db.exec(`set request.jwt.claim.sub='${A}';`);
  await db.exec('reset role; set role service_role;');
  const workerJob=(await db.query("select * from public.claim_next_background_run('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')")).rows[0];
  assert.equal(workerJob.run_id,'goal-bg');
  const finished={...initial,status:'Done',tasks:[{id:'task-bg',status:'Done',output:'result'}]};
  assert.equal((await db.query('select public.checkpoint_background_run($1,$2,$3,$4,$5,$6,$7,$8)',[workspace,'goal-bg',workerJob.lease_token,'worker-finished','run.finished',{},finished,A])).rows[0].checkpoint_background_run,true);
  await db.exec('reset role;');
  assert.equal((await db.query("select status from public.workspace_background_jobs where run_id='goal-bg'")).rows[0].status,'completed');
  await db.exec(`set role authenticated; set request.jwt.claim.sub='${A}';`);
  const state={id:'goal-1',status:'Running',tasks:[{id:'task-1',status:'Running'}]};
  await db.query('select * from public.checkpoint_workspace_run($1,$2,$3,$4,$5,$6,$7)',[workspace,'goal-1',tokenA,'event-1','task.started',{taskId:'task-1'},state]);
  const duplicate=await db.query('select * from public.checkpoint_workspace_run($1,$2,$3,$4,$5,$6,$7)',[workspace,'goal-1',tokenA,'event-1','task.started',{taskId:'task-1'}, {id:'goal-1',status:'Done',tasks:[]}]);
  assert.deepEqual(duplicate.rows[0].run_state,state);
  await db.exec(`set request.jwt.claim.sub='33333333-3333-4333-8333-333333333333';`);
  await assert.rejects(db.query('select * from public.claim_workspace_run($1,$2,$3,$4)',[workspace,'goal-1',{id:'goal-1',status:'Running',tasks:[]},outsider]),/Workspace membership required/i);
  await assert.rejects(db.query('select public.remove_workspace_member($1,$2)',[workspace,B]),/Workspace manager access required/i);
  await db.exec('reset role;');
  assert.equal((await db.query('select role from public.workspace_members where workspace_id=$1 and user_id=$2',[workspace,B])).rows[0].role,'member');
  await db.exec(`update public.workspace_members set role='admin' where workspace_id='${workspace}' and user_id='${B}'; insert into public.workspace_members(workspace_id,user_id,role) values('${workspace}','33333333-3333-4333-8333-333333333333','member'); set role authenticated; set request.jwt.claim.sub='${B}';`);
  assert.equal((await db.query('select * from public.workspace_run_events where workspace_id=$1',[workspace])).rows.length,4);
  await assert.rejects(db.query('select lease_token from public.workspace_runs where workspace_id=$1',[workspace]),/permission denied/i);
  assert.equal((await db.query('select * from public.list_workspace_members($1)',[workspace])).rows.length,3);
  await assert.rejects(db.query('select * from public.create_workspace_invite($1,$2,$3,$4)',[workspace,'admininvite@example.test','admin','e'.repeat(64)]),/only the owner/i);
  assert.equal((await db.query('select public.remove_workspace_member($1,$2)',[workspace,'33333333-3333-4333-8333-333333333333'])).rows[0].remove_workspace_member,true);
  await assert.rejects(db.query('select public.remove_workspace_member($1,$2)',[workspace,A]),/owner cannot be removed/i);
  await db.exec(`set request.jwt.claim.sub='${A}';`);
  assert.equal((await db.query('select public.release_workspace_run($1,$2,$3,$4)',[workspace,'goal-1',tokenA,'release-1'])).rows[0].release_workspace_run,true);
  await assert.rejects(db.query('select * from public.remove_workspace_member($1,$2)',[workspace,A]),/owner cannot be removed/i);
  await db.exec(`reset role; update public.workspace_invites set expires_at=now()-interval '1 day' where workspace_id='${workspace}' and email='new@example.test'; set role authenticated; set request.jwt.claim.sub='${A}';`);
  assert.equal((await db.query('select * from public.list_workspace_invites($1)',[workspace])).rows.length,0);
  await db.query('select * from public.create_workspace_invite($1,$2,$3,$4)',[workspace,'new@example.test','member','e'.repeat(64)]);
  assert.equal((await db.query('select * from public.list_workspace_invites($1)',[workspace])).rows.length,1);
  await db.exec(`set request.jwt.claim.sub='${B}';`);
  const resumed=await db.query('select * from public.claim_workspace_run($1,$2,$3,$4)',[workspace,'goal-1',state,tokenB]);
  assert.equal(resumed.rows[0].claimed,true);
  await assert.rejects(db.query('select * from public.checkpoint_workspace_run($1,$2,$3,$4,$5,$6,$7)',[workspace,'goal-1',tokenA,'event-old','task.started',{},state]),/lease expired or belongs/i);
  await db.exec(`set request.jwt.claim.sub='${A}';`);
  assert.equal((await db.query('select public.remove_workspace_member($1,$2)',[workspace,B])).rows[0].remove_workspace_member,true);
  assert.equal((await db.query('select * from public.workspace_members where workspace_id=$1 and user_id=$2',[workspace,B])).rows.length,0);
  await db.exec(`set request.jwt.claim.sub='33333333-3333-4333-8333-333333333333';`);
  await assert.rejects(db.query('select * from public.claim_workspace_run($1,$2,$3,$4)',[workspace,'goal-1',state,'dddddddd-dddd-4ddd-8ddd-dddddddddddd']),/Workspace membership required/i);
 } finally { await db.close(); }
});
