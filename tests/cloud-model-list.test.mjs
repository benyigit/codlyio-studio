import test from 'node:test';
import assert from 'node:assert/strict';
import {handleRuntime} from '../lib/runtime-handler.mjs';

const draft={workspaceId:'workspace-test',employeeId:'staff-0',operation:'listModels',apiKey:'discovery-fixture'};
const authorize=async()=>({id:'user-A',workspaceRole:'admin'});
const request=(provider,extra={})=>new Request('https://studio.test/api/routes',{method:'POST',body:JSON.stringify({...draft,provider,...extra})});

test('model discovery uses official authenticated catalogs and returns only chat model IDs',async()=>{
  const cases=[
    {provider:'OpenAI-compatible',addresses:['https://api.openai.com/v1/models'],header:'authorization',bodies:[{data:[{id:'gpt-test'},{id:'text-embedding-3-small'}]}],models:['gpt-test']},
    {provider:'OpenRouter',addresses:['https://openrouter.ai/api/v1/models/user'],header:'authorization',bodies:[{data:[{id:'vendor/chat',architecture:{output_modalities:['text']}},{id:'vendor/image',architecture:{output_modalities:['image']}}]}],models:['vendor/chat']},
    {provider:'Anthropic',addresses:['https://api.anthropic.com/v1/models?limit=1000','https://api.anthropic.com/v1/models?limit=1000&after_id=one'],header:'x-api-key',bodies:[{data:[{id:'claude-test'}],has_more:true,last_id:'one'},{data:[{id:'claude-test-2'},{id:'claude-test'}]}],models:['claude-test','claude-test-2']},
    {provider:'Google Gemini',addresses:['https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000','https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&pageToken=next'],header:'x-goog-api-key',bodies:[{models:[{name:'models/gemini-test',supportedGenerationMethods:['generateContent']},{name:'models/embed',supportedGenerationMethods:['embedContent']}],nextPageToken:'next'},{models:[{name:'models/gemini-next',supportedGenerationMethods:['generateContent']}]}],models:['gemini-test','gemini-next']}
  ];
  for(const scenario of cases) {
    let page=0;
    const response=await handleRuntime(request(scenario.provider),{authorize,env:{},fetcher:async(url,opts)=>{
      assert.equal(url,scenario.addresses[page]);
      assert.equal(opts.headers[scenario.header],scenario.header==='authorization'?'Bearer '+draft.apiKey:draft.apiKey);
      assert.equal(opts.method,'GET');
      assert.equal(opts.redirect,'error');
      assert.ok(opts.signal instanceof AbortSignal);
      return Response.json(scenario.bodies[page++]);
    }});
    assert.equal(response.status,200);
    assert.equal(page,scenario.addresses.length);
    assert.deepEqual(await response.json(),{models:scenario.models});
  }
});

test('discovery reuses only the matching saved key, makes no writes, and rejects unauthorized discovery',async()=>{
  let catalogCalls=0;
  const vault={
    get:async()=>({provider:'Anthropic',baseUrl:'https://api.anthropic.com',apiKey:'saved-key'}),
    save:()=>assert.fail('discovery must not save a draft')
  };
  const options={authorize,routeVault:vault,fetcher:async(_url,opts)=>{
    catalogCalls++;
    assert.equal(opts.headers['x-api-key'],'saved-key');
    return Response.json({data:[]});
  }};
  assert.equal((await handleRuntime(request('Anthropic',{apiKey:''}),options)).status,200);
  assert.equal((await handleRuntime(request('Anthropic',{apiKey:'',baseUrl:'https://api.anthropic.com/other'}),options)).status,400);
  assert.equal((await handleRuntime(request('OpenRouter',{apiKey:''}),options)).status,400);
  assert.equal((await handleRuntime(request('Anthropic',{baseUrl:'https://outside.test'}),options)).status,400);
  assert.equal((await handleRuntime(request('Anthropic'),{...options,authorize:async()=>({id:'member',workspaceRole:'member'})})).status,403);
  assert.equal(catalogCalls,1);
});

test('provider model list errors never reveal credentials or unfiltered response content',async()=>{
  const response=await handleRuntime(request('Anthropic'),{authorize,fetcher:async()=>Response.json({error:{message:draft.apiKey}},{status:401})});
  assert.equal(response.status,422);
  const error=await response.json();
  assert.match(error.error,/rejected the API key/);
  assert.ok(!error.error.includes(draft.apiKey));
});
