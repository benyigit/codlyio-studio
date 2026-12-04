import { access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { fetchPublicPage, fetchRenderAsset } from './audit-handler.mjs';

const fail = (message, status) => { throw Object.assign(new Error(message), {status}); };
let active = false;

async function chromeExecutable() {
  const candidates = [
    process.env.CODLY_CHROME_EXECUTABLE,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
      .filter(Boolean).map(dir => join(dir, 'Google', 'Chrome', 'Application', 'chrome.exe')),
    chromium.executablePath()
  ].filter(Boolean);
  for (const file of candidates) {
    try { await access(file, constants.X_OK); return file; } catch { /* Try the next installation. */ }
  }
  fail('Install Chrome or set CODLY_CHROME_EXECUTABLE to run a browser inspection on this device.', 503);
}

// The browser has no direct network route. Its initial HTML and a bounded set of
// same-origin scripts and styles come through the DNS-pinned public HTTPS client.
export async function inspectBrowserPage(input, deps = {}) {
  if (active) fail('A browser inspection is already running on this device.', 409);
  active = true;
  let browser, deadline;
  try {
    const source = await (deps.fetchPublicPage || fetchPublicPage)(input);
    const origin = new URL(source.url).origin;
    browser = await chromium.launch({
      executablePath:await chromeExecutable(), headless:true, chromiumSandbox:true, timeout:30000,
      args:['--proxy-server=http://127.0.0.1:9', '--proxy-bypass-list=<-loopback>', '--host-resolver-rules=MAP * ~NOTFOUND', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp']
    });
    deadline = setTimeout(() => browser.close().catch(() => {}), 25000);
    const context = await browser.newContext({acceptDownloads:false, serviceWorkers:'block', viewport:{width:1280,height:800}});
    const page = await context.newPage();
    context.on('page', other => { if (other !== page) other.close().catch(() => {}); });
    let initialized = false, served = 0, attempted = 0, blocked = 0, bytes = 0;
    const failures = [];
    page.on('pageerror', error => { if (failures.length < 5) failures.push(String(error.message).slice(0,240)); });
    await context.routeWebSocket('**/*', route => route.close());
    await context.route('**/*', async route => {
      try {
        const req = route.request();
        const url = new URL(req.url());
        const type = req.resourceType();
        if (!initialized && req.method() === 'GET' && type === 'document' && url.href === source.url) {
          initialized = true;
          return await route.fulfill({status:source.status, contentType:'text/html; charset=utf-8', body:source.html,
            headers:{'content-security-policy':"sandbox allow-scripts allow-same-origin; default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src data:; frame-src 'none'; form-action 'none'; base-uri 'self'; worker-src 'none'; connect-src 'none'"}});
        }
        if (req.method() !== 'GET' || url.origin !== origin || !['stylesheet','script'].includes(type) || attempted >= 10 || bytes >= 4000000) {
          blocked++; return await route.abort();
        }
        attempted++;
        const asset = await (deps.fetchRenderAsset || fetchRenderAsset)(url.href, origin, type);
        bytes += Buffer.byteLength(asset.body);
        if (bytes > 4000000) { blocked++; return await route.abort(); }
        served++;
        await route.fulfill({status:asset.status, contentType:asset.type, body:asset.body});
      } catch { blocked++; await route.abort().catch(() => {}); }
    });
    await page.goto(source.url, {waitUntil:'domcontentloaded', timeout:18000});
    await page.waitForLoadState('load', {timeout:2500}).catch(() => {});
    const metrics = await page.evaluate(() => ({
      title: document.title.slice(0,300), headings:document.querySelectorAll('h1').length,
      links:document.querySelectorAll('a[href]').length,
      buttons:document.querySelectorAll('button,[role="button"]').length,
      forms:document.forms.length, visibleText:Boolean(document.body?.innerText.trim())
    }));
    return {kind:'browser-observation', url:source.url, observedAt:new Date().toISOString(), status:source.status,
      engine:'Chromium', metrics, scriptErrors:failures, resources:{served,blocked}};
  } finally { clearTimeout(deadline); try { await browser?.close(); } finally { active = false; } }
}
