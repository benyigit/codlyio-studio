import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { openWorkspaceEventFeed } from '../workspace-events.js';

const dbMigration = name => readFile(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8');

test('event feed replays committed revisions once, isolates tenants, and leaves no cursor gap on rollback', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema private;
      create role anon;
      create role authenticated;
      create schema auth;
      create table public.workspaces (id text primary key);
      insert into public.workspaces values ('workspace-a'), ('workspace-b');
      create function private.is_workspace_member(text) returns boolean language sql stable
      as $$ select $1 = current_setting('test.workspace', true) $$;
      create table public.workspace_snapshots (workspace_id text primary key, revision bigint not null);
      create table public.workspace_runs (workspace_id text not null, run_id text not null, revision bigint not null);
    `);
    await db.exec(await dbMigration('20261212000000_workspace_events.sql'));
    await db.exec("insert into public.workspace_snapshots values ('workspace-a', 1), ('workspace-b', 1);");
    await db.exec(`
      begin;
      update public.workspace_snapshots set revision = 2 where workspace_id = 'workspace-a';
      rollback;
    `);
    await db.exec(`
      update public.workspace_snapshots set revision = 2 where workspace_id = 'workspace-a';
      update public.workspace_snapshots set revision = 2 where workspace_id = 'workspace-a';
      insert into public.workspace_runs values ('workspace-a', 'run-1', 1);
      update public.workspace_runs set revision = 2 where run_id = 'run-1';
      set role authenticated;
      set test.workspace = 'workspace-a';
    `);
    const read = (ws, after, size) => db.query('select * from public.workspace_events_since($1,$2,$3)', [ws, after, size]);
    const pageOne = (await read('workspace-a', '0', 2)).rows;
    assert.deepEqual(pageOne.map(e => [e.sequence, e.event_type, e.entity_revision]), [
      ['1', 'snapshot.updated', '1'], ['2', 'snapshot.updated', '2']
    ]);
    const resumed = (await read('workspace-a', pageOne.at(-1).sequence, 2)).rows;
    assert.deepEqual(resumed.map(e => [e.sequence, e.entity_id, e.entity_revision]), [
      ['3', 'run-1', '1'], ['4', 'run-1', '2']
    ]);
    assert.deepEqual((await read('workspace-a', '4', 2)).rows, []);
    assert.deepEqual((await read('workspace-b', '0', 2)).rows, []);
    await assert.rejects(read('workspace-a', '0', 201), /Invalid event cursor/);
    await assert.rejects(db.exec("delete from public.workspace_events"), /permission denied/i);
    await db.exec("reset role; set role anon;");
    await assert.rejects(read('workspace-a', '0', 2), /permission denied/i);
  } finally { await db.close(); }
});

test('two clients replay independently after disconnect and a failed apply does not advance their cursor', async () => {
  const events = [{ sequence: '1' }];
  const hooks = [];
  let failApply = false;
  const client = {
    channel() {
      const hook = {};
      hooks.push(hook);
      return {
        on(_type, _filter, callback) { hook.live = callback; return this; },
        subscribe(callback) { hook.status = callback; return this; }
      };
    },
    async rpc(_name, { after_sequence }) {
      return { data: events.filter(e => BigInt(e.sequence) > BigInt(after_sequence)) };
    },
    removeChannel() {}
  };
  const readings = [[], []], errors = [];
  const start = (i, after = '0') => openWorkspaceEventFeed(client, 'workspace-a', {
    after,
    async apply(rows) {
      if (i === 1 && failApply) throw new Error('Temporary storage failure');
      readings[i].push(...rows.map(row => row.sequence));
    },
    onError: error => errors.push(error.message)
  });
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const desktop = start(0);
  const mobile = start(1);
  await tick();
  mobile.unsubscribe();
  events.push({ sequence: '2' }, { sequence: '3' });
  await Promise.all([hooks[0].live(), hooks[0].live()]);
  assert.deepEqual(readings, [['1', '2', '3'], ['1']]);
  failApply = true;
  const restored = start(1, mobile.cursor);
  await tick();
  assert.equal(restored.cursor, '1');
  assert.deepEqual(errors, ['Temporary storage failure']);
  failApply = false;
  hooks[2].status('SUBSCRIBED');
  await tick();
  assert.deepEqual(readings, [['1', '2', '3'], ['1', '2', '3']]);
  assert.equal(restored.cursor, '3');
  desktop.unsubscribe();
  restored.unsubscribe();
});

test('approval status wakes both clients without proposal data and replay returns scoped task history', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema private;
      create role anon;
      create role authenticated;
      create table public.workspaces(id text primary key);
      insert into public.workspaces values ('a'),('b');
      create function private.is_workspace_member(text) returns boolean language sql stable
        as $$ select $1=current_setting('test.workspace',true) $$;
      create table public.workspace_snapshots(workspace_id text,revision bigint,data jsonb,updated_at timestamptz);
      create table public.workspace_runs(workspace_id text,run_id text,revision bigint,state jsonb,updated_at timestamptz);
      create table public.external_actions(workspace_id text,id text,status text,proposal jsonb);
      grant select on public.workspace_snapshots,public.workspace_runs to authenticated;
      alter table public.workspace_snapshots enable row level security;
      create policy read_ws on public.workspace_snapshots for select using(private.is_workspace_member(workspace_id));
    `);
    for (const file of ['20261212000000_workspace_events.sql','20261213000000_client_sync.sql']) {
      await db.exec(await dbMigration(file));
    }
    await db.exec(`
      insert into workspace_snapshots values ('a',1,'{}','2026-01-01'),('b',1,'{}','2026-01-01');
      insert into workspace_runs values ('a','r',1,'{"id":"r","peerQuestions":[{"answer":"ok"}]}','2026-01-02');
      insert into external_actions values ('a','test','proposed','{"private":"secret"}');
      update external_actions set status='proposed';
      update external_actions set status='cancelled' where status='proposed';
      update external_actions set status='running' where status='proposed';
      set role authenticated; set test.workspace='a';
    `);
    const rows=(await db.query("select * from workspace_events_since('a',1,100)")).rows;
    assert.deepEqual(rows.map(r=>r.event_type),['run.updated','approval.updated','approval.updated']);
    assert.equal(JSON.stringify(rows).includes('secret'),false);
    const read=async (id,after,known)=>(await db.query('select workspace_event_state($1,$2,4,$3) as page',[id,after,known])).rows[0].page;
    assert.equal(await read('b',0,0),null);
    assert.equal((await read('a',1,1)).runs[0].state.peerQuestions[0].answer,'ok');
    assert.equal((await read('a',2,1)).runs.length,0);
    assert.equal((await read('a',2,0)).runs.length,1);
    assert.equal((await read('a',1,1)).snapshot,null);
  } finally { await db.close(); }
});
