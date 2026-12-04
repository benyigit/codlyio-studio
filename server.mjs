import { handleActions } from './lib/actions-handler.mjs';
import { handleBilling } from './lib/billing-handler.mjs';
import { handleComposio } from "./lib/composio-handler.mjs";
import { handleRuntime, authorize } from "./lib/runtime-handler.mjs";
import { listDeviceModels } from "./device-model-client.js";
import { handleAudit } from "./lib/audit-handler.mjs";
import { handleResearch } from "./lib/research-handler.mjs";
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { marketingPages, renderSitemap } from './marketing/render.mjs';

const ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)));
const HOST = "127.0.0.1";
const PORT = Number(process.env.CODLY_OFFICE_PORT || 4321);

try {
  const localEnv = await readFile(resolve(ROOT, ".env.local"), "utf8");
  for (const line of localEnv.split(/\r?\n/)) {
    const match = line.match(/^\s*(CODLY_SUPABASE_URL|CODLY_SUPABASE_PUBLISHABLE_KEY|CODLY_SUPABASE_SECRET_KEY|CODLY_MODEL_KEY_ENCRYPTION_KEY|BRAVE_SEARCH_API_KEY)\s*=\s*(.*?)\s*$/);
    if (!match || process.env[match[1]]) continue;
    process.env[match[1]] = match[2].replace(/^(?:"(.*)"|'(.*)')$/, (_, doubleQuoted, singleQuoted) => doubleQuoted ?? singleQuoted);
  }
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}

const SUPABASE_URL = String(process.env.CODLY_SUPABASE_URL || "").trim();
const SUPABASE_PUBLISHABLE_KEY = String(process.env.CODLY_SUPABASE_PUBLISHABLE_KEY || "").trim();
const MAX_BODY = 1024 * 1024;
const marketing = marketingPages();

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8"
};

function sendJson(response, status, data) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff"
  });
  response.end(JSON.stringify(data));
}

function readJson(request) {
  return new Promise((resolveBody, reject) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
      if (Buffer.byteLength(body) > MAX_BODY) {
        reject(Object.assign(new Error("Request body is too large."), { status: 413 }));
        request.destroy();
      }
    });
    request.on("end", () => {
      try { resolveBody(JSON.parse(body || "{}")); }
      catch { reject(Object.assign(new Error("Request body must be valid JSON."), { status: 400 })); }
    });
    request.on("error", reject);
  });
}

function validateLocalRequest(request, response) {
  const host = String(request.headers.host || "").toLowerCase();
  const allowedHosts = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
  if (!allowedHosts.has(host)) {
    sendJson(response, 403, { error: "This local service only accepts requests addressed to localhost." });
    return false;
  }
  const origin = request.headers.origin;
  if (origin && origin !== `http://127.0.0.1:${PORT}` && origin !== `http://localhost:${PORT}`) {
    sendJson(response, 403, { error: "Requests from this website are not allowed." });
    return false;
  }
  return true;
}

async function serveStatic(pathname, response) {
  if (pathname === '/sitemap.xml') {
    response.writeHead(200, {'content-type':'application/xml; charset=utf-8','cache-control':'no-cache','x-content-type-options':'nosniff'});
    response.end(renderSitemap());
    return;
  }
  const route = pathname === '/index.html' ? '/' : pathname.replace(/\/$/, '') || '/';
  if (marketing.has(route)) {
    response.writeHead(200, {'content-type':'text/html; charset=utf-8','cache-control':'no-cache','x-content-type-options':'nosniff'});
    response.end(marketing.get(route));
    return;
  }
  const requested = pathname === "/"
    ? "/index.html"
    : pathname === "/office" || pathname === "/office/"
      ? "/office.html"
      : ["/privacy", "/privacy/", "/terms", "/terms/", "/cookies", "/cookies/"].includes(pathname)
        ? `/${pathname.split("/").filter(Boolean)[0]}.html`
      : decodeURIComponent(pathname);
  if (requested.split("/").some(part => part.startsWith(".")) || /\.(?:mjs|sql|json|md|lock)$/.test(requested) || requested.startsWith("/tests/") || requested.startsWith("/lib/")) {
    sendJson(response, 404, { error: "File not found." }); return;
  }
  const filePath = resolve(ROOT, `.${requested}`);
  if (filePath !== ROOT && !filePath.startsWith(ROOT + sep)) {
    sendJson(response, 403, { error: "Path is outside the application directory." });
    return;
  }
  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new Error("Not a file.");
    const contents = await readFile(filePath);
    response.writeHead(200, {
      "content-type": mimeTypes[extname(filePath)] || "application/octet-stream",
      "cache-control": "no-cache",
      "x-content-type-options": "nosniff"
    });
    response.end(contents);
  } catch {
    sendJson(response, 404, { error: "File not found." });
  }
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url || "/", `http://${request.headers.host || `${HOST}:${PORT}`}`);
  if (request.method === "GET" && url.pathname === "/api/config") {
    sendJson(response, 200, {
      supabaseUrl: SUPABASE_URL,
      supabasePublishableKey: SUPABASE_PUBLISHABLE_KEY
    });
    return;
  }
  if (!validateLocalRequest(request, response)) return;

  try {
    if (url.pathname.startsWith("/api/")) {
      if (url.pathname === "/api/billing") {
        const webRequest=new Request(url,{method:request.method,headers:request.headers,...(request.method==="POST"?{body:request,duplex:"half"}:{})});
        const reply=await handleBilling(webRequest);
        response.writeHead(reply.status,Object.fromEntries(reply.headers)); response.end(await reply.text()); return;
      }
      const body = request.method === "POST" ? await readJson(request) : undefined;
      const webRequest = new Request(url, {
        method: request.method,
        headers: request.headers,
        body: body ? JSON.stringify(body) : undefined
      });
      if (url.pathname === "/api/browser-qa") {
        if (request.method !== "POST") { sendJson(response, 405, {error:"Method not allowed."}); return; }
        if (!/^workspace-[\w-]{1,120}$/.test(body?.workspaceId || "") || typeof body.url !== "string" || body.url.length > 2048) {
          sendJson(response, 400, {error:"A workspace and public HTTPS page URL are required."}); return;
        }
        const actor = await authorize(webRequest, body.workspaceId, true);
        if (actor.workspace?.emergency) { sendJson(response, 409, {error:"Emergency stop is active for this workspace."}); return; }
        const { inspectBrowserPage } = await import("./lib/browser-qa.mjs");
        sendJson(response, 200, {report:await inspectBrowserPage(body.url)}); return;
      }
      if (url.pathname === "/api/local-models") {
        if (request.method !== 'POST') { sendJson(response, 405, {error:'Method not allowed.'}); return; }
        if (!/^workspace-[\w-]{1,120}$/.test(body?.workspaceId || '')) { sendJson(response, 400, {error:'A workspace is required.'}); return; }
        await authorize(webRequest, body.workspaceId, true);
        const models = await listDeviceModels(body, fetch, webRequest.signal, true);
        sendJson(response, 200, {models});
        return;
      }
      const result = url.pathname === "/api/actions" ? await handleActions(webRequest) : url.pathname === "/api/integrations" ? await handleComposio(webRequest) : url.pathname === "/api/audit" ? await handleAudit(webRequest) : url.pathname === "/api/research" ? await handleResearch(webRequest) : await handleRuntime(webRequest, { local: true });
      response.writeHead(result.status, Object.fromEntries(result.headers));
      response.end(await result.text());
      return;
    }
    if (request.method === "GET" || request.method === "HEAD") {
      await serveStatic(url.pathname, response);
      return;
    }
    sendJson(response, 404, { error: "Endpoint not found." });
  } catch (error) {
    sendJson(response, error.status || 502, { error: error.message || "The request failed." });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Codly Office is available at http://${HOST}:${PORT}`);
  console.log("Cloud provider keys are stored encrypted server-side; local-runtime keys stay in tab memory.");
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
