// A hosted Studio cannot reach a user's loopback server. Only device providers
// use this transport; it never receives the Studio session or cookies.
const ports = { 'LM Studio': 1234, Ollama: 11434 };
export const isDeviceProvider = provider => Object.hasOwn(ports, provider);

export function deviceBaseUrl(provider, baseUrl, localGateway = false) {
  if (!isDeviceProvider(provider)) throw new Error('Choose LM Studio or Ollama.');
  let url;
  try { url = new URL(baseUrl || 'http://127.0.0.1:' + ports[provider]); }
  catch { throw new Error('Enter a valid local model server URL.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Use an HTTP or HTTPS model server address without credentials or query parameters.');
  }
  if (!localGateway && (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || !['', '/', '/v1', '/v1/'].includes(url.pathname))) {
    throw new Error('Use the localhost address of your model server, with an optional /v1 path.');
  }
  return url.origin + (url.pathname.replace(/\/+$/, '') || '/v1');
}

async function deviceRequest(route, path, fetcher, body, signal, localGateway = false) {
  const headers = body ? { 'content-type': 'application/json' } : {};
  if (route.apiKey) headers.authorization = 'Bearer ' + route.apiKey;
  const timeout = AbortSignal.timeout(body ? 120000 : 15000);
  const url = deviceBaseUrl(route.provider, route.baseUrl, localGateway) + path;
  let response;
  try {
    response = await fetcher(url, {
      method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined,
      credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    if (timeout.aborted) throw new Error('The local model timed out. Check that the model is loaded and retry.');
    throw new Error('Could not reach the local model server. Start the server, allow Studio in its CORS settings and allow local network access in the browser.');
  }
  if (response.status === 401 || response.status === 403) throw new Error('The local server denied access. Check its API token and allowed origins.');
  if (!response.ok) throw new Error('Local model server returned HTTP ' + response.status + '. Check the model ID and server logs.');
  try { return await response.json(); }
  catch { throw new Error('The local server returned an invalid response. Check the model server address.'); }
}

export async function listDeviceModels(route, fetcher, signal, localGateway = false) {
  const result = await deviceRequest(route, '/models', fetcher, null, signal, localGateway);
  if (!Array.isArray(result.data)) throw new Error('This server did not return an OpenAI-compatible model list.');
  return [...new Set(result.data.map(item => item?.id).filter(id => typeof id === 'string' && id.trim()))];
}

export async function chatWithDevice(route, messages, fetcher, signal) {
  if (!Array.isArray(messages) || !messages.length || messages.length > 30 ||
      messages.some(m => !['system', 'user', 'assistant'].includes(m?.role) || typeof m.content !== 'string' || !m.content.trim() || m.content.length > 100000)) {
    throw new Error('Invalid messages for the local model.');
  }
  if (route.requiresKey && !route.apiKey) throw new Error('Enter this device model’s API token again in the employee settings.');
  const result = await deviceRequest(route, '/chat/completions', fetcher, {model: route.model, messages, stream: false}, signal);
  const text = result.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw new Error('The local model returned no answer. Check that a chat model is loaded.');
  return {text, usage: result.usage || null, provider: route.provider, model: route.model};
}
