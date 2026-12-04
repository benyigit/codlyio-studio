import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchRenderAsset } from '../lib/audit-handler.mjs';
import { browserObservation, outputEvidenceKind, resolveBrowserTarget, taskCapability } from '../team-plan.js';

test('isolated browser resources require a public same-origin HTTPS script or stylesheet',async()=>{
 const deps={lookup:async()=>[{address:'93.184.216.34',family:4}],requestPage:async()=>({status:200,headers:{'content-type':'text/javascript'},body:'document.title="Rendered"'})};
 const origin='https://site.example';
 assert.equal((await fetchRenderAsset(origin+'/app.js',origin,'script',deps)).type,'text/javascript');
 await assert.rejects(fetchRenderAsset('https://other.example/app.js',origin,'script',deps),/scope/);
 await assert.rejects(fetchRenderAsset(origin+'/write',origin,'xhr',deps),/scope/);
 await assert.rejects(fetchRenderAsset(origin+'/app.js',origin,'script',{...deps,lookup:async()=>[{address:'127.0.0.1',family:4}]}),/safely/);
 await assert.rejects(fetchRenderAsset(origin+'/app.js',origin,'script',{...deps,requestPage:async()=>({status:302,headers:{location:'https://other.example'}})}),/unavailable/);
});

test('browser load checks and manual interactive outcomes retain distinct provenance',()=>{
 const goal={title:'Check https://demo.example/'};
 const check={title:'Render the DOM in Chromium'};
 assert.equal(taskCapability(check),'browser-check');
 assert.equal(resolveBrowserTarget(check,goal),'https://demo.example/');
 assert.equal(taskCapability({title:'Ödeme akışını test et'}),'browser-test');
 const observed=browserObservation({url:'https://demo.example/cart',outcome:'issue',observedAt:new Date().toISOString(),note:'Button did not work.'});
 assert.equal(outputEvidenceKind({evidence:observed}),'user-observation');
 assert.equal(browserObservation({...observed,url:'file:///invalid'}),null);
 assert.equal(outputEvidenceKind({evidence:{kind:'browser-observation',engine:'Chromium',metrics:{headings:1},observedAt:new Date().toISOString()}}),'browser-observation');
});

test('installed Chromium observes DOM changes and first-party script exceptions', async t => {
  const { inspectBrowserPage } = await import('../lib/browser-qa.mjs');
  const url = 'https://fixture.example/';
  let report;
  try {
    report = await inspectBrowserPage(url, {
      fetchPublicPage: async () => ({
        url, status: 200,
        html: '<h1>Fixture</h1><a href="/help">Help</a><script src="/test.js"></script>'
      }),
      fetchRenderAsset: async asset => {
        assert.equal(asset, url + 'test.js');
        return {status:200, type:'text/javascript', body:'document.title="Loaded by Chrome"; throw Error("observed fixture error");'};
      }
    });
  } catch (error) {
    if (error.status === 503 && error.message.startsWith('Install Chrome')) {
      t.skip('Install Chrome or set CODLY_CHROME_EXECUTABLE to exercise local browser rendering.');
      return;
    }
    throw error;
  }
  assert.equal(report.kind, 'browser-observation');
  assert.equal(report.metrics.title, 'Loaded by Chrome');
  assert.equal(report.metrics.headings, 1);
  assert.equal(report.metrics.links, 1);
  assert.deepEqual(report.scriptErrors, ['observed fixture error']);
});

test('an operational step mislabeled as text still requires external evidence', () => {
  assert.equal(taskCapability({title:'Publish a post to Instagram', capability:'text'}), 'connected-action');
  assert.equal(taskCapability({title:'Instagram gönderisini yayınla', capability:'text'}), 'connected-action');
  assert.equal(taskCapability({title:'Draft an Instagram post', capability:'text'}), 'text');
  assert.equal(taskCapability({title:'Checkout test planı hazırla', capability:'text'}), 'text');
  assert.equal(taskCapability({title:'Read the competitor research brief and summarize', capability:'text'}), 'text');
});

test('browser resource validation accepts native public IPv6 and excludes special-purpose address space',async()=>{
  const origin='https://site.example';
  let requests=0;
  const read=address=>fetchRenderAsset(origin+'/style.css',origin,'stylesheet',{
    lookup:async()=>[{address,family:6}],
    requestPage:async()=>{requests++;return {status:200,headers:{'content-type':'text/css'},body:'body{}'};}
  });
  for(const address of ['2001:db8::1','3fff:0::1','2002::1','2001:0::1','2::1']) await assert.rejects(read(address),/safely/);
  assert.equal(requests,0);
  await read('2606:4700:4700::1111');
  assert.equal(requests,1);
});
