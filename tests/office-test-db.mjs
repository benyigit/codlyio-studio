import {readFile} from 'node:fs/promises';
const migration = name => readFile(new URL('../supabase/migrations/'+name+'.sql',import.meta.url),'utf8');
export async function initializeOfficeTestDb(db){
    await db.exec(`create role anon;create role authenticated;create role service_role;create schema private;create schema auth;create schema net;create schema cron;
      create table auth.users(id uuid primary key);create table public.workspaces(id text primary key);
      create table public.workspace_members(workspace_id text,user_id uuid,role text);
      create table public.workspace_snapshots(workspace_id text,data jsonb,revision bigint not null default 1);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function private.is_workspace_member(w text) returns boolean language sql security definer stable as $$select exists(select from public.workspace_members where workspace_id=w and user_id=auth.uid())$$;
      create function private.can_manage_workspace(w text) returns boolean language sql security definer stable as $$select exists(select from public.workspace_members where workspace_id=w and user_id=auth.uid() and role in ('owner','admin'))$$;
      create table net.http_request_queue(id bigserial primary key,body jsonb);create table net._http_response(id bigint);
      create function net.http_post(url text,body jsonb,timeout_milliseconds integer) returns bigint language sql as $$insert into net.http_request_queue(body) values ($2) returning id$$;
      create function cron.schedule(text,text,text) returns bigint language sql as $$select 1::bigint$$;`);
    for (const name of ['20261105194310_workspace_run_ledger','20261105223909_encrypted_employee_model_routes','20261106230000_background_run_queue','20261107090000_background_run_owner_guard','20261204022358_scoped_worker_dispatch','20261204022405_recurring_studio_workflows','20261204023449_preserve_resumed_work','20261212000000_workspace_events','20261212010000_peer_dispatch','20261212020000_task_directives','20261212030000_office_memory','20261212040000_task_note_duplicate_receipts']) {
      await db.exec((await migration(name)).replace(/^create extension .*?;$/gm,''));
    }
}
