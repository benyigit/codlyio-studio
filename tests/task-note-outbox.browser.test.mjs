import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {chromium} from 'playwright-core';

const executable = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium'].find(path=>path && existsSync(path));

test('queued notes persist and exactly one tab claims each delivery', {skip:!executable}, async t=>{
  const moduleSource=readFileSync(resolve('task-note-outbox.js'));
  const server=createServer((req,res)=>{
    if(req.url==='/task-note-outbox.js'){
      res.writeHead(200,{'content-type':'text/javascript'});res.end(moduleSource);
    }else{res.writeHead(200,{'content-type':'text/html'});res.end('<!doctype html><title>Outbox test</title>');}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const browser=await chromium.launch({headless:true,executablePath:executable});
  t.after(()=>browser.close());
  const context=await browser.newContext();
  const base=`http://127.0.0.1:${server.address().port}`;
  const first=await context.newPage(),second=await context.newPage();
  await Promise.all([first.goto(base),second.goto(base)]);
  const load=async page=>page.evaluate(async()=>{
    const {createTaskNoteOutbox}=await import('/task-note-outbox.js');
    window.outbox=createTaskNoteOutbox();
    window.scope={actor:'owner-a',project:'test-project',workspace:'room-a'};
  });
  await Promise.all([load(first),load(second)]);
  await first.evaluate(()=>outbox.queue({...scope,id:'11111111-1111-4111-8111-111111111111',run:'run-1',task:'task-1',employee:'staff-1',text:'Persist this',spread:false}));
  await first.reload();await load(first);
  assert.equal((await first.evaluate(()=>outbox.list(scope))).length,1,'reload retains pending note');
  const claims=await Promise.all([first.evaluate(()=>outbox.claim(scope)),second.evaluate(()=>outbox.claim(scope))]);
  assert.equal(claims.filter(Boolean).length,1,'two tabs cannot claim the same note');
  assert.equal(await second.evaluate(()=>outbox.cancel('11111111-1111-4111-8111-111111111111',scope)),false,'in-flight note cannot be cancelled');
  await first.evaluate(()=>outbox.retry('11111111-1111-4111-8111-111111111111',scope));
  assert.equal((await second.evaluate(()=>outbox.list(scope)))[0].id,claims.find(Boolean).id,'retry keeps idempotency key');
  assert.equal((await second.evaluate(()=>outbox.list({...scope,actor:'owner-b'}))).length,0,'other account cannot see note');
  assert.equal((await second.evaluate(()=>outbox.list({...scope,project:'other-project'}))).length,0,'other project cannot see note');
  assert.equal((await second.evaluate(()=>outbox.list({...scope,workspace:'room-b'}))).length,0,'other workspace cannot see note');
  assert.equal(await second.evaluate(()=>outbox.cancel('11111111-1111-4111-8111-111111111111',{...scope,actor:'owner-b'})),false,'other account cannot cancel note');
  assert.equal(await second.evaluate(()=>outbox.cancel('11111111-1111-4111-8111-111111111111',scope)),true,'owner can cancel pending note');
  assert.equal((await first.evaluate(()=>outbox.list(scope))).length,0);
  await first.evaluate(()=>outbox.queue({...scope,id:'22222222-2222-4222-8222-222222222222',run:'run-2',task:'task-2',employee:'staff-2',text:'Keep on failure',spread:false}));
  await first.evaluate(()=>outbox.claim(scope));
  await first.evaluate(()=>outbox.fail('22222222-2222-4222-8222-222222222222',scope,'Server rejected'));
  assert.equal((await second.evaluate(()=>outbox.list(scope)))[0].status,'failed','failed note is retained');
  await assert.rejects(first.evaluate(()=>outbox.queue({...scope,id:'33333333-3333-4333-8333-333333333333',run:'run-3',task:'task-3',employee:'staff-3',text:'Unsafe spread',spread:true})),/one-employee/);
  await first.evaluate(()=>outbox.queue({...scope,id:'44444444-4444-4444-8444-444444444444',run:'run-4',task:'task-4',employee:'staff-4',text:'Conflict survives',spread:false}));
  await first.evaluate(()=>outbox.claim(scope));
  await first.evaluate(()=>outbox.conflict('44444444-4444-4444-8444-444444444444',scope,{confirmation:'review-token',previous:['Earlier note']}));
  const conflict=(await second.evaluate(()=>outbox.list(scope))).find(row=>row.run==='run-4');
  assert.equal(conflict.status,'conflict','conflict survives in shared storage');
  assert.equal(conflict.confirmation,'review-token');
  assert.equal(await second.evaluate(()=>outbox.claim(scope)),null,'failed/conflicted run is not sent silently');
  await second.evaluate(()=>outbox.confirm('44444444-4444-4444-8444-444444444444',scope));
  assert.equal((await second.evaluate(()=>outbox.claim(scope))).id,conflict.id,'explicit confirmation enables delivery');
});
