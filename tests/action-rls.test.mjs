import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
test('action ledger RLS isolates users, locks approved inputs and prevents replay',async()=>{
 const db=new PGlite();
 try {
 await db.exec(`create schema auth; create role anon; create role authenticated; grant usage on schema public,auth to authenticated; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$; create table public.workspace_snapshots(user_id uuid,data jsonb); grant select on public.workspace_snapshots to authenticated; insert into auth.users values('${A}'),('${B}'); insert into public.workspace_snapshots values('${A}','{"workspaces":[{"id":"workspace-A"}]}'),('${B}','{"workspaces":[{"id":"workspace-B"}]}');`);
 await db.exec(await readFile(new URL('../supabase/migrations/20261102012555_external_actions.sql',import.meta.url),'utf8'));
 await db.exec(`set role authenticated; set request.jwt.claim.sub='${A}';`);
 const insert=(id,owner=A,ws='workspace-A')=>db.query(`insert into external_actions(id,user_id,workspace_id,run_id,employee_id,proposal,signature) values($1::uuid,$2::uuid,$3,$1::text,'staff-1','{}','test')`,[id,owner,ws]);
 await assert.rejects(insert('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B,'workspace-B'),/row-level security/);
 await assert.rejects(insert('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',A,'workspace-B'),/row-level security/);
 await insert('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
 await db.exec(`update external_actions set status='proposed',proposal='{"tool":"GMAIL_SEND_EMAIL"}',signature='signed';`);
 await assert.rejects(db.exec(`update external_actions set proposal='{}',status='running';`),/immutable/);
 await db.exec(`update external_actions set status='running'; update external_actions set status='done',result='{"ok":true}';`);
 await assert.rejects(db.exec(`update external_actions set status='proposed';`),/Invalid action transition/);
 await db.exec(`set request.jwt.claim.sub='${B}';`);
 assert.equal((await db.query('select * from external_actions')).rows.length,0);
 assert.equal((await db.query(`update external_actions set status='running' returning id`)).rows.length,0);
 await assert.rejects(db.exec('delete from external_actions'),/permission denied/);
 }finally{await db.close();}
});
