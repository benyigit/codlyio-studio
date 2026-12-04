import { lookup as lookupCallback } from 'node:dns';
import { BlockList, isIP } from 'node:net';
import { request as httpsRequest } from 'node:https';
import { promisify } from 'node:util';
import { authorize } from './runtime-handler.mjs';

const lookup = promisify(lookupCallback);
const MAX_HTML_BYTES = 1_500_000;
const MAX_REDIRECTS = 4;
const json = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };

function isPublicIpv4(address) {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some(value => !Number.isInteger(value) || value < 0 || value > 255)) return false;
  const [a, b, c] = parts;
  return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) || (a === 192 && b === 0 && c === 2) ||
    (a === 192 && b === 88 && c === 99) || (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113) || (a === 255 && b === 255 && c === 255));
}

// Public websites use native global unicast. Exclude transition mechanisms,
// documentation ranges and the IETF protocol-assignment block.
const globalIpv6 = new BlockList();
globalIpv6.addSubnet('2000::',3,'ipv6');
const specialIpv6 = new BlockList();
for (const [network,prefix] of [['2001::',23],['2001:db8::',32],['2002::',16],['3ffe::',16],['3fff::',20]]) {
  specialIpv6.addSubnet(network,prefix,'ipv6');
}
function isPublicIpv6(address) {
  return isIP(address) === 6 && !address.includes('%') && globalIpv6.check(address,'ipv6') && !specialIpv6.check(address,'ipv6');
}

export function validateAuditUrl(value) {
  let url;
  try { url = new URL(value); } catch { fail('Enter a valid website URL.'); }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') || url.hostname.endsWith('.local')) {
    fail('Only public HTTPS websites on the standard port can be audited.');
  }
  const host = url.hostname.toLowerCase().replace(/\.$/,'').replace(/^\[|\]$/g,'');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local') || isIP(host)) fail('Enter a public website hostname.');
  url.hash = '';
  return url;
}

async function resolvePublicAddress(hostname, resolver = lookup) {
  const records = await resolver(hostname, { all: true, verbatim: true });
  if (!records.length || records.some(record => !(record.family === 4 && isPublicIpv4(record.address) || record.family === 6 && isPublicIpv6(record.address)))) {
    fail('This website resolves to an address that cannot be audited safely.', 422);
  }
  return records[0];
}

function requestPinned(url, address, accept = 'text/html,application/xhtml+xml') {
  return new Promise((resolveRequest, rejectRequest) => {
    const request = httpsRequest(url, {
      method: 'GET',
      headers: { 'user-agent': 'CodlyioSiteAudit/1.0 (+https://codlyio.com)', accept, 'accept-encoding': 'identity' },
      family: address.family,
      lookup(_hostname, options, callback) { if (options.all) callback(null, [address]); else callback(null, address.address, address.family); },
      servername: url.hostname,
      rejectUnauthorized: true,
      timeout: 9000,
      agent: false
    }, response => {
      const chunks = [];
      let size = 0;
      response.once('error', rejectRequest);
      response.once('aborted', () => rejectRequest(Object.assign(new Error('The website interrupted its response.'), {status:502})));
      response.on('data', chunk => {
        size += chunk.length;
        if (size > MAX_HTML_BYTES) { request.destroy(Object.assign(new Error('The website page is too large to inspect safely.'), { status: 413 })); return; }
        chunks.push(chunk);
      });
      response.on('end', () => resolveRequest({ status: response.statusCode || 0, headers: response.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    request.on('timeout', () => request.destroy(Object.assign(new Error('The website took too long to respond.'), { status: 504 })));
    const deadline = setTimeout(() => request.destroy(Object.assign(new Error('The website inspection reached its time limit.'), { status: 504 })), 12000);
    request.on('close', () => clearTimeout(deadline));
    request.on('error', rejectRequest);
    request.end();
  });
}

export async function fetchRenderAsset(input, origin, resourceType, deps = {}) {
  const url = validateAuditUrl(input);
  if (url.origin !== origin || !['stylesheet','script'].includes(resourceType)) fail('Browser asset is out of scope.', 422);
  const css = resourceType === 'stylesheet';
  const address = await resolvePublicAddress(url.hostname, deps.lookup || lookup);
  const response = await (deps.requestPage || requestPinned)(url, address, css ? 'text/css' : 'application/javascript,text/javascript');
  const type = String(response.headers?.['content-type'] || '').split(';')[0].trim().toLowerCase();
  const okType = css ? type === 'text/css' : ['text/javascript','application/javascript','application/x-javascript','text/ecmascript','application/ecmascript'].includes(type);
  if (response.status !== 200 || !okType) fail('Browser asset was unavailable.', 422);
  return {status:response.status, type, body:response.body};
}

export async function fetchPublicPage(input, deps = {}) {
  const resolver = deps.lookup || lookup;
  const fetchPage = deps.requestPage || requestPinned;
  let url = validateAuditUrl(input);
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    const address = await resolvePublicAddress(url.hostname, resolver);
    const response = await fetchPage(url, address);
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers?.location;
      if (!location || redirects === MAX_REDIRECTS) fail('The website redirected too many times.', 422);
      url = validateAuditUrl(new URL(location, url).toString());
      continue;
    }
    const contentType = String(response.headers?.['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (!['text/html','application/xhtml+xml'].includes(contentType)) fail('The URL did not return an HTML page.', 422);
    return { url: url.toString(), status: response.status, html: response.body };
  }
  fail('The website could not be reached safely.', 422);
}

function decodeEntities(value) {
  const codePoint = raw => { const value = Number(raw); return Number.isInteger(value) && value >= 0 && value <= 0x10ffff ? String.fromCodePoint(value) : '�'; };
  return value.replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&#(\d+);/g, (_, n) => codePoint(n)).replace(/&#x([\da-f]+);/gi, (_, n) => codePoint(parseInt(n, 16)));
}
export function extractReadablePageText(html) {
  const withoutNonContent=String(html||'').replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|noscript|svg|iframe|object|template|head|nav|footer)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ').replace(/<(br|\/p|\/h[1-6]|\/li|\/article|\/section|\/div)\b[^>]*>/gi,'\n');
  return decodeEntities(withoutNonContent.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim()).slice(0,12000);
}
const cleanText = value => decodeEntities(String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 320);

export function analyzeHtml(html, url, status, observedAt = new Date().toISOString()) {
  const title = cleanText(html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1]);
  const descriptionTag = html.match(/<meta\b(?=[^>]*\bname\s*=\s*['"]description['"])[^>]*>/i)?.[0] || '';
  const description = decodeEntities(descriptionTag.match(/\bcontent\s*=\s*(['"])([\s\S]*?)\1/i)?.[2] || '').trim().slice(0, 320);
  const h1Count = (html.match(/<h1\b/gi) || []).length;
  const lang = html.match(/<html\b[^>]*\blang\s*=\s*(['"])(.*?)\1/i)?.[2] || '';
  const viewport = /<meta\b(?=[^>]*\bname\s*=\s*['"]viewport['"])[^>]*>/i.test(html);
  const imageCount = (html.match(/<img\b/gi) || []).length;
  const imagesWithAlt = (html.match(/<img\b(?=[^>]*\balt\s*=\s*(['"])[\s\S]*?\1)[^>]*>/gi) || []).length;
  const findings = [];
  const add = (severity, id, titleText, evidence) => findings.push({ severity, id, title: titleText, evidence, sourceUrl: url, observedAt });
  if (status < 200 || status >= 400) add('error', 'http-status', 'Homepage did not return a successful status', `HTTP ${status}`);
  else add('pass', 'http-status', 'Homepage responded successfully', `HTTP ${status}`);
  if (!title) add('warning', 'title', 'Page title is missing', 'No <title> element was returned in the HTML response.');
  else add('pass', 'title', 'Page title is present', title);
  if (!description) add('warning', 'description', 'Meta description is missing', 'No description meta tag was returned in the HTML response.');
  else add('pass', 'description', 'Meta description is present', description);
  if (h1Count !== 1) add('warning', 'h1-count', 'The page should have one clear main heading', `${h1Count} H1 heading${h1Count === 1 ? '' : 's'} found in the returned HTML.`);
  else add('pass', 'h1-count', 'One main heading is present', 'Exactly one H1 heading was found in the returned HTML.');
  if (!viewport) add('warning', 'viewport', 'Mobile viewport metadata is missing', 'No viewport meta tag was returned in the HTML response.');
  else add('pass', 'viewport', 'Mobile viewport metadata is present', 'A viewport meta tag was found.');
  if (!lang) add('warning', 'document-language', 'Document language is not declared', 'The HTML element has no lang attribute.');
  else add('pass', 'document-language', 'Document language is declared', `lang="${lang}"`);
  if (imageCount && imagesWithAlt < imageCount) add('warning', 'image-alt', 'Some images lack alternative text', `${imageCount - imagesWithAlt} of ${imageCount} image tags have no alt attribute.`);
  else add('pass', 'image-alt', imageCount ? 'Image alternative text is present' : 'No inline images were found', `${imagesWithAlt} image tags with alt text out of ${imageCount}.`);
  return { url, status, observedAt, method: 'Direct HTTPS HTML inspection', title, findings };
}

export async function handleAudit(request, deps = {}) {
  try {
    if (request.method !== 'POST') fail('Method not allowed.', 405);
    const raw = await request.text();
    if (raw.length > 4096) fail('Request is too large.', 413);
    let body;
    try { body = JSON.parse(raw || '{}'); } catch { fail('Invalid JSON.'); }
    const workspaceId = body?.workspaceId;
    if (typeof workspaceId !== 'string' || !/^workspace-[\w-]{1,120}$/.test(workspaceId)) fail('A workspace is required.');
    if (typeof body.url !== 'string' || body.url.length > 2048) fail('Enter one website URL.');
    await (deps.authorize || authorize)(request, workspaceId, false);
    const page = await (deps.fetchPublicPage || fetchPublicPage)(body.url, deps);
    const report = analyzeHtml(page.html, page.url, page.status, (deps.now || (() => new Date()))().toISOString());
    return json({ report });
  } catch (error) {
    const message = error.status === 401 ? 'Sign in before running a website audit.' : error.status ? error.message : 'The website could not be inspected. No unsupported findings were created.';
    return json({ error: message }, error.status || 502);
  }
}
