import test from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'node:http';import {once} from 'node:events';import {callModel} from '../lib/model-runtime.mjs';
test('OpenAI, Anthropic and Gemini request/response protocols work against a local fixture',async()=>{
 const received=[];
 const server=createServer(async(req,res)=>{let raw='';for await(const c of req)raw+=c;const body=JSON.parse(raw);received.push({url:req.url,body,headers:req.headers});res.setHeader('content-type','application/json');
 if(req.url.includes('generateContent'))res.end(JSON.stringify({candidates:[{content:{parts:[{text:'Gemini result'}]}}],usageMetadata:{totalTokenCount:9}}));
 else if(req.url.endsWith('/messages'))res.end(JSON.stringify({content:[{type:'text',text:'Anthropic result'}],usage:{input_tokens:3,output_tokens:4}}));
 else res.end(JSON.stringify({choices:[{message:{content:'OpenAI result'}}],usage:{total_tokens:6}}));});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 try{const baseUrl='http://127.0.0.1:'+server.address().port;for(const [provider,text] of [['OpenAI-compatible','OpenAI result'],['Anthropic','Anthropic result'],['Google Gemini','Gemini result']]){const result=await callModel({provider,model:'fixture-model',apiKey:'dummy',baseUrl},[{role:'system',content:'System instructions'},{role:'user',content:'Hello'}]);assert.equal(result.text,text);}
 assert.equal(received[0].headers.authorization,'Bearer dummy');assert.equal(received[1].body.system,'System instructions');assert.equal(received[2].body.systemInstruction.parts[0].text,'System instructions');
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
