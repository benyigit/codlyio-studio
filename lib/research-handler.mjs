import { authorize } from './runtime-handler.mjs';
import { analyzeHtml, extractReadablePageText, fetchPublicPage } from './audit-handler.mjs';

const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};

export async function fetchResearchSources(urls,deps={}){
 if(!Array.isArray(urls)||urls.length<1||urls.length>3)fail('Provide one to three public HTTPS source URLs.');
 const retrieve=deps.fetchPublicPage||fetchPublicPage;
 return Promise.all(urls.map(async url=>{
  const page=await retrieve(url,deps);
  const retrievedAt=(deps.now||(()=>new Date()))().toISOString();
  const report=analyzeHtml(page.html,page.url,page.status,retrievedAt);
  const text=extractReadablePageText(page.html);
  if(!text)fail(`No readable page text was returned by ${page.url}.`,422);
  return {url:page.url,status:page.status,title:report.title,retrievedAt,text};
 }));
}

export async function handleResearch(request,deps={}){
 try{
  if(request.method!=='POST')fail('Method not allowed.',405);
  const raw=await request.text();if(raw.length>16384)fail('Request is too large.',413);
  let body;try{body=JSON.parse(raw||'{}');}catch{fail('Invalid JSON.');}
  const workspaceId=body?.workspaceId;
  if(typeof workspaceId!=='string'||!/^workspace-[\w-]{1,120}$/.test(workspaceId))fail('A workspace is required.');
  if(!Array.isArray(body.urls)||body.urls.length<1||body.urls.length>3||body.urls.some(url=>typeof url!=='string'||url.length>2048))fail('Provide one to three public HTTPS source URLs.');
  await (deps.authorize||authorize)(request,workspaceId,false);
  const sources=await (deps.fetchResearchSources||fetchResearchSources)(body.urls,deps);
  return json({sources});
 }catch(error){
  const message=error.status===401?'Sign in before researching websites.':error.status?error.message:'The source pages could not be fetched safely.';
  return json({error:message},error.status||502);
 }
}
