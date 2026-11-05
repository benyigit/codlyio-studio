import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';

const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';
const migration=()=>readFile(new URL('../supabase/migrations/20261105194202_workspace_memberships.sql',import.meta.url),'utf8');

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
