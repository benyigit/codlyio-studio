import { authorize } from './runtime-handler.mjs';
import { analyzeHtml, extractReadablePageText, fetchPublicPage } from './audit-handler.mjs';

const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};

export function requirePricedResearchSource(urls, budgets) {
  if (!urls.length && ['daily','weekly','action'].some(key => Object.hasOwn(budgets || {}, key))) {
    fail('Provide source URLs to research with a monetary ceiling enabled.',409);
  }
}

export async function discoverResearchUrls(query, deps = {}) {
  const key = deps.searchKey ?? process.env.BRAVE_SEARCH_API_KEY;
  if (!key) fail('Web search is not configured. Add public HTTPS links under Source URLs, then resume this step.', 409);
  const url = new URL('https://api.search.brave.com/res/v1/web/search');
  url.searchParams.set('q', query);
  url.searchParams.set('count', '6');
  const response = await (deps.fetcher || fetch)(url, {
    headers: {accept:'application/json', 'X-Subscription-Token':key},
    redirect:'error', signal:AbortSignal.timeout(6500)
  });
  if (!response.ok) fail('Web search is unavailable. Add public HTTPS links under Source URLs or retry later.', 503);
  const data = await response.json();
  const urls = new Set();
  for (const hit of data.web?.results || []) {
    try {
      const page = new URL(hit.url);
      if (page.protocol !== 'https:' || page.username || page.password || page.port || page.href.length > 2048) continue;
      page.hash = '';
      urls.add(page.href);
      if (urls.size === 3) break;
    } catch { /* Skip invalid search results. */ }
  }
  if (!urls.size) fail('Search returned no public pages. Add source links or try a more specific query.', 422);
  return [...urls];
}

export async function fetchResearchSources(urls, deps={}) {
  if (!Array.isArray(urls) || urls.length > 3) fail('Provide up to three public HTTPS source URLs.');
  if (!urls.length) {
    const query = String(deps.query || '').trim();
    if (!query || query.length > 360) fail('Provide a search query or public source URLs.');
    urls = await discoverResearchUrls(query, deps);
  }
  const retrieve = deps.fetchPublicPage || fetchPublicPage;
  const results = await Promise.allSettled(urls.map(async url => {
    const page = await retrieve(url, deps);
    if (page.status < 200 || page.status >= 300) fail('The source page did not return successful HTTP content.', 422);
    const retrievedAt = (deps.now || (() => new Date()))().toISOString();
    const report = analyzeHtml(page.html, page.url, page.status, retrievedAt);
    const text = extractReadablePageText(page.html);
    if (!text) fail('The source page contained no readable text.', 422);
    return {url:page.url, status:page.status, title:report.title, retrievedAt, text};
  }));
  const sources = results.filter(result => result.status === 'fulfilled').map(result => result.value);
  if (!sources.length) fail('No readable source pages were retrieved. Add another public HTTPS source and retry.', 422);
  return sources;
}

export async function handleResearch(request,deps={}){
 try{
  if(request.method!=='POST')fail('Method not allowed.',405);
  const raw=await request.text();if(raw.length>16384)fail('Request is too large.',413);
  let body;try{body=JSON.parse(raw||'{}');}catch{fail('Invalid JSON.');}
  const workspaceId=body?.workspaceId;
  if(typeof workspaceId!=='string'||!/^workspace-[\w-]{1,120}$/.test(workspaceId))fail('A workspace is required.');
  if(!Array.isArray(body.urls)||body.urls.length>3||body.urls.some(url=>typeof url!=='string'||url.length>2048))fail('Provide one to three public HTTPS source URLs.');
  if(!body.urls.length && (typeof body.query!=='string' || !body.query.trim() || body.query.length>360)) fail('Provide a search query or source URLs.');
  const actor=await (deps.authorize||authorize)(request,workspaceId,false);
  if(actor?.workspace?.emergency) fail('Emergency stop is active for this workspace.',409);
  requirePricedResearchSource(body.urls, actor?.budgets);
  const sources=await (deps.fetchResearchSources||fetchResearchSources)(body.urls,{...deps,query:body.query});
  return json({sources});
 }catch(error){
  const message=error.status===401?'Sign in before researching websites.':error.status?error.message:'The source pages could not be fetched safely.';
  return json({error:message},error.status||502);
 }
}
