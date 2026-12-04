import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {callModel, getProviderUrl} from '../lib/model-runtime.mjs';

const messages=[{role:'system',content:'System instructions'},{role:'user',content:'Hello'}];

async function listen(t, handler) {
  const server=createServer(handler);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>{
    server.close(resolve);
    server.closeAllConnections();
  }));
  return 'http://127.0.0.1:'+server.address().port;
}

test('each supported cloud provider sends the correct protocol and receives its answer',async t=>{
  const received=[];
  const base=await listen(t,async(req,res)=>{
    let raw='';
    for await(const chunk of req) raw+=chunk;
    const body=JSON.parse(raw);
    received.push({url:req.url,body,headers:req.headers});
    res.setHeader('content-type','application/json');
    if(req.url.includes('generateContent')) res.end(JSON.stringify({candidates:[{content:{parts:[{text:'Gemini result'}]}}],usageMetadata:{totalTokenCount:9}}));
    else if(req.url.endsWith('/messages')) res.end(JSON.stringify({content:[{type:'text',text:'Anthropic result'}],usage:{input_tokens:3,output_tokens:4}}));
    else res.end(JSON.stringify({choices:[{message:{content:'Chat result'}}],usage:{total_tokens:6}}));
  });

  const routes=[
    ['OpenAI-compatible', '/v1', 'fixture-model', 'Chat result', '/v1/chat/completions'],
    ['OpenRouter',       '/api/v1', 'vendor/model', 'Chat result', '/api/v1/chat/completions'],
    ['Anthropic',        '/v1', 'fixture-model', 'Anthropic result', '/v1/messages'],
    ['Google Gemini',    '/v1beta', 'models/fixture-model', 'Gemini result', '/v1beta/models/fixture-model:generateContent']
  ];
  for(const [provider,prefix,model,answer,path] of routes) {
    const result=await callModel({provider,model,apiKey:'fixture-key',baseUrl:base+prefix},messages);
    assert.equal(result.text,answer);
    assert.equal(received.at(-1).url,path);
  }
  assert.equal(received[0].body.temperature,undefined);
  assert.equal(received[0].headers.authorization,'Bearer fixture-key');
  assert.equal(received[1].headers.authorization,'Bearer fixture-key');
  assert.equal(received[2].headers['x-api-key'],'fixture-key');
  assert.equal(received[2].body.system,'System instructions');
  assert.equal(received[3].headers['x-goog-api-key'],'fixture-key');
  assert.equal(received[3].body.systemInstruction.parts[0].text,'System instructions');
  assert.equal(getProviderUrl({provider:'OpenAI-compatible',baseUrl:'https://api.openai.com'}).pathname,'/v1');
  assert.equal(getProviderUrl({provider:'OpenRouter',baseUrl:'https://openrouter.ai'}).pathname,'/api/v1');
});

test('provider failures give actionable errors and never relay echoed keys',async t=>{
  let status=401;
  const baseUrl=await listen(t,(_req,res)=>{
    res.writeHead(status,{'content-type':'application/json'});
    res.end(JSON.stringify({error:{message:'Invalid token: secret-key-echo',code:'example'}}));
  });
  for(const [httpStatus,expected] of [[401,/API key/],[404,/model ID/],[429,/quota/],[503,/temporarily unavailable/]]) {
    status=httpStatus;
    await assert.rejects(callModel({provider:'OpenRouter',model:'fixture',apiKey:'secret-key-echo',baseUrl},messages),error=>{
      assert.match(error.message,expected);
      assert.ok(!error.message.includes('secret-key-echo'));
      return true;
    });
  }
});

test('official OpenAI Responses-only chat reuses the same deadline and returns only assistant output text',async t=>{
  const requests=[];
  const route={provider:'OpenAI-compatible',model:'responses-fixture',apiKey:'fixture'};
  const conversation=[...messages,{role:'assistant',content:'Earlier answer'},{role:'user',content:'Review it'}];
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    requests.push({url,init});
    if(requests.length===1) return Response.json({error:{message:'This model is not supported in the v1/chat/completions endpoint. Did you mean to use v1/responses?',param:'model'}},{status:404});
    return Response.json({output:[
      {type:'reasoning',summary:[{text:'reasoning'}]},
      {type:'message',role:'assistant',content:[{type:'output_text',text:'Final answer'}]}
    ],usage:{input_tokens:10,output_tokens:2,total_tokens:12}});
  });
  const result=await callModel(route,conversation);
  assert.deepEqual(requests.map(r=>r.url),['https://api.openai.com/v1/chat/completions','https://api.openai.com/v1/responses']);
  assert.deepEqual(JSON.parse(requests[1].init.body),{model:route.model,input:conversation,store:false});
  assert.equal(requests[1].init.headers.authorization,'Bearer fixture');
  assert.equal(requests[0].init.signal,requests[1].init.signal);
  assert.equal(result.text,'Final answer');
  assert.equal(result.usage.total_tokens,12);
});

test('billing, rate limits, timeouts, invalid inputs and non-OpenAI endpoints never trigger a Responses replay',async t=>{
  for(const [status,error] of [
    [402,{message:'Payment required'}],[429,{message:'Rate limited'}],[504,{message:'Timed out'}],
    [400,{param:'messages',message:'This content is not supported in chat completions.'}],
    [404,{param:'model',message:'That model does not exist.'}],
    [400,{message:'This model is not supported in chat completions; use v1/completions.'}]
  ]) {
    const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({error},{status}));
    await assert.rejects(callModel({provider:'OpenAI-compatible',model:'test',apiKey:'key'},messages));
    assert.equal(mock.mock.callCount(),1);
    mock.mock.restore();
  }
  const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({error:{message:'This model is only supported in the Responses API.'}},{status:400}));
  await assert.rejects(callModel({provider:'OpenAI-compatible',model:'test',apiKey:'key',baseUrl:'http://localhost:1234/v1'},messages));
  assert.equal(mock.mock.callCount(),1);
});
