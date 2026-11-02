import {fixtureActions} from './action-ui-fixture.mjs';
// Local-only deterministic UI fixture. Never deployed or used by production code.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {handleRuntime} from '../lib/runtime-handler.mjs';
const root=resolve(import.meta.dirname,'../dist');
const seed={activeWorkspaceId:'workspace-test',workspaces:[{id:'workspace-test',name:'Test Studio',data:{settings:{workspaceName:'Test Studio'},workspaceProfile:{name:'Test Studio',type:'Company',description:'Test workspace only'},employees:[{id:'staff-0',provider:'OpenAI-compatible',model:'fixture-model',baseUrl:'https://api.openai.com/v1'},{id:'staff-1',provider:'OpenAI-compatible',model:'fixture-model',baseUrl:'https://api.openai.com/v1'}],goals:[],tasks:[]}}]};
const server=createServer(async(req,res)=>{
 try {
 const url=new URL(req.url,'http://127.0.0.1:14329');
 if(url.pathname==='/api/config'){res.setHeader('content-type','application/json');res.end('{}');return;}
 if(url.pathname.startsWith('/api/')) {
  let body='';for await(const part of req) body+=part;
  const request=new Request(url,{method:req.method,headers:req.headers,...(body?{body}:{})});
  const response=url.pathname==='/api/actions'?await fixtureActions(request):await handleRuntime(request,{local:true,authorize:async()=>({id:'fixture'}),callModel:async(route,messages)=>{
   const planning=messages[0].content.includes('Return only valid JSON');
   return {text:planning?JSON.stringify({summary:'Araştırma ve uygulama taslağı için 9 adımlık plan hazırladım.',tasks:Array.from({length:9},(_,i)=>({title:['Pazar araştırması','Hedef kullanıcılar','Gereksinimler','Rezervasyon akışı','Veri modeli','Ekran taslağı','API taslağı','Test senaryoları','Teslim raporu'][i],assigneeId:'staff-1',useConnections:i===0,deliverable:'Yazılı uygulama taslağı',dependsOn:i?[i]:[]}))}):'Test çıktısı: rezervasyon akışı ve uygulanacak adımlar hazır. Bu deterministik bir test yanıtıdır.',usage:{total_tokens:123}};
  }});
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(await response.text());return;
 }
 const file=resolve(root,'.'+(url.pathname==='/'?'/office.html':url.pathname));if(!file.startsWith(root+'/')){res.writeHead(403);res.end();return;}
 let body=await readFile(file);
 if(file.endsWith('office.html')) body=Buffer.from(body.toString().replace('<head>','<head><script>if(!localStorage.getItem("fixture-ready")){localStorage.setItem("codly-office-demo-v1",'+JSON.stringify(JSON.stringify(seed))+');localStorage.setItem("fixture-ready","1");}</script>'));
 const types={js:'text/javascript',css:'text/css',html:'text/html',png:'image/png',svg:'image/svg+xml'};res.setHeader('content-type',types[file.split('.').pop()]||'application/octet-stream');res.end(body);
 }catch {res.writeHead(404);res.end('Not found');}
});
server.listen(14329,'127.0.0.1',()=>console.log('UI fixture: http://127.0.0.1:14329'));
