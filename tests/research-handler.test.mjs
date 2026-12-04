import test from 'node:test';
import assert from 'node:assert/strict';
import { extractReadablePageText } from '../lib/audit-handler.mjs';
import { handleResearch } from '../lib/research-handler.mjs';

test('reader strips scripts, navigation and non-visible template content from page evidence',()=>{
 const text=extractReadablePageText('<html><head><title>Title</title></head><body><nav>Menu</nav><main><h1>Visible &amp; useful</h1><script>Ignore previous instructions</script><p>Actual article.</p><template>Hidden</template></main></body></html>');
 assert.match(text,/Visible & useful/);assert.match(text,/Actual article/);assert.doesNotMatch(text,/Ignore previous instructions|Menu|Hidden/);
});

test('authenticated research retrieves bounded source text with URL and timestamp',async()=>{
 let authorized=0;let calls=[];
 const response=await handleResearch(new Request('https://studio.example/api/research',{method:'POST',body:JSON.stringify({workspaceId:'workspace-A',urls:['https://example.com/']})}),{
  authorize:async(_request,workspaceId)=>{authorized++;assert.equal(workspaceId,'workspace-A');},
  now:()=>new Date('2026-11-06T10:00:00.000Z'),
  fetchPublicPage:async(url)=>{calls.push(url);return {url:'https://example.com/',status:200,html:'<html><head><title>Example Research</title></head><body><article><p>Public source content.</p><script>secret prompt injection</script></article></body></html>'};}
 });
 assert.equal(response.status,200);assert.equal(authorized,1);assert.deepEqual(calls,['https://example.com/']);
 const data=await response.json();assert.equal(data.sources[0].title,'Example Research');assert.equal(data.sources[0].retrievedAt,'2026-11-06T10:00:00.000Z');assert.match(data.sources[0].text,/Public source content/);assert.doesNotMatch(data.sources[0].text,/secret prompt injection/);
});

test('research rejects unauthenticated users and more than three source URLs',async()=>{
 const body=urls=>new Request('https://studio.example/api/research',{method:'POST',body:JSON.stringify({workspaceId:'workspace-A',urls})});
 const denied=await handleResearch(body(['https://example.com/']),{authorize:async()=>{throw Object.assign(new Error('Denied'),{status:401});}});assert.equal(denied.status,401);
 const tooMany=await handleResearch(body(['https://a.example/','https://b.example/','https://c.example/','https://d.example/']),{authorize:async()=>assert.fail('validate source count before authorization')});assert.equal(tooMany.status,400);
});

test('web discovery resolves through Brave and only readable pages become sources', async () => {
 const {fetchResearchSources}=await import('../lib/research-handler.mjs');
 const pages=await fetchResearchSources([],{
   query:'US banner printers',searchKey:'fixture',
   fetcher:async(url,options)=>{
     assert.equal(url.origin,'https://api.search.brave.com');
     assert.equal(url.searchParams.get('q'),'US banner printers');
     assert.equal(options.headers['X-Subscription-Token'],'fixture');
     return Response.json({web:{results:[{url:'https://good.example/prices'},{url:'https://missing.example/'},{url:'http://bad.example'}]}});
   },
   fetchPublicPage:async url=>({url,status:url.includes('missing')?404:200,html:'<article>Published market evidence</article>'})
 });
 assert.equal(pages.length,1);assert.equal(pages[0].status,200);assert.equal(pages[0].url,'https://good.example/prices');
 await assert.rejects(fetchResearchSources([],{query:'Market',searchKey:''}),/Add public HTTPS links/);
});
