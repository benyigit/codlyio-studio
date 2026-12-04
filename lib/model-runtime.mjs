const localProviders = new Set(["Ollama", "LM Studio"]);
export function routeSummary(route) {
  return {
    employeeId: route.employeeId,
    provider: route.provider,
    model: route.model,
    baseUrl: route.baseUrl,
    keyConfigured: Boolean(route.apiKey)
  };
}

export function getProviderUrl(route) {
  const defaults = {
    "OpenAI-compatible": "https://api.openai.com/v1",
    Anthropic: "https://api.anthropic.com",
    "Google Gemini": "https://generativelanguage.googleapis.com",
    OpenRouter: "https://openrouter.ai/api/v1",
    Ollama: "http://127.0.0.1:11434/v1",
    "LM Studio": "http://127.0.0.1:1234/v1"
  };
  const value = route.baseUrl || defaults[route.provider];
  if (!value) throw Object.assign(new Error("Enter a base URL for this provider."), { status: 400 });
  let url;
  try { url = new URL(value); }
  catch { throw Object.assign(new Error("The provider base URL is not valid."), { status: 400 }); }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw Object.assign(new Error("Provider URLs must use HTTP or HTTPS."), { status: 400 });
  }
  if (url.pathname === "/" && defaults[route.provider]) {
    const standard = new URL(defaults[route.provider]);
    if (url.origin === standard.origin) url.pathname = standard.pathname;
  }
  return url;
}

function endpoint(baseUrl, suffix) {
  const url = new URL(baseUrl);
  const basePath = url.pathname.replace(/\/+$/, "");
  if (basePath.endsWith(suffix)) return url.toString();
  url.pathname = `${basePath}${suffix}`.replace(/\/+/g, "/");
  return url.toString();
}

async function readProviderResponse(response, parsed) {
  const data = parsed ?? await response.json().catch(() => ({}));
  if (!response.ok || data?.error) {
    // Providers can echo a key or prompt in an error. Only expose our own messages.
    const status = response.ok ? Number(data.error.code) : response.status;
    const details = data?.error?.details;
    const invalidKey = Array.isArray(details) && details.some(item => item?.reason === "API_KEY_INVALID");
    if (status === 401 || invalidKey) throw Object.assign(new Error("The model provider rejected the API key. Check the key and save it again."), { status: 422 });
    if (status === 403 || status === 404) throw Object.assign(new Error("Check the model ID and this key’s access to the selected model."), { status: 422 });
    if (status === 402 || data?.error?.code === "insufficient_quota") throw Object.assign(new Error("Check the billing balance and quota for this model provider account."), { status: 422 });
    if (status === 429) throw Object.assign(new Error("The model provider’s rate or quota limit was reached. Check your limits before retrying."), { status: 429 });
    if (status === 400 || status === 422) throw Object.assign(new Error("The provider rejected this request. Check the model ID and that the model supports chat."), { status: 422 });
    throw Object.assign(new Error("The model provider is temporarily unavailable. Try again later."), { status: 503 });
  }
  return data;
}

// Use the provider's fixed catalog endpoint. A route's editable chat base URL
// must never determine where catalog credentials are sent.
const modelCatalogs = {
  "OpenAI-compatible": "https://api.openai.com/v1/models",
  Anthropic: "https://api.anthropic.com/v1/models",
  "Google Gemini": "https://generativelanguage.googleapis.com/v1beta/models",
  OpenRouter: "https://openrouter.ai/api/v1/models/user"
};

export async function listCloudModels(route, fetcher=fetch) {
  const url = new URL(modelCatalogs[route.provider]);
  const headers = { accept: "application/json" };
  const gemini = route.provider === "Google Gemini";
  const anthropic = route.provider === "Anthropic";
  if (gemini) {
    headers["x-goog-api-key"] = route.apiKey;
    url.searchParams.set("pageSize", "1000");
  } else if (anthropic) {
    headers["x-api-key"] = route.apiKey;
    headers["anthropic-version"] = "2023-06-01";
    url.searchParams.set("limit", "1000");
  } else {
    headers.authorization = `Bearer ${route.apiKey}`;
  }
  const ids = new Set();
  const signal = route.signal || AbortSignal.timeout(12_000);
  for (let page=0; page<8; page++) {
    const response = await fetcher(url.toString(), {method:"GET",headers,redirect:"error",signal});
    const data = await readProviderResponse(response);
    const entries = gemini ? data.models : data.data;
    if (!Array.isArray(entries)) throw Object.assign(new Error("The model provider returned an unreadable model list."), { status:503 });
    for (const entry of entries) {
      if (!entry || typeof entry !== "object") continue;
      if (gemini && !entry.supportedGenerationMethods?.includes("generateContent")) continue;
      if (route.provider === "OpenRouter" && Array.isArray(entry.architecture?.output_modalities) && !entry.architecture.output_modalities.includes("text")) continue;
      const id = gemini ? String(entry.name || "").replace(/^models\//,"") : entry.id;
      if (typeof id !== "string" || !/^[\w][\w.:/@-]{0,199}$/.test(id)) continue;
      if (route.provider === "OpenAI-compatible" && /^(?:text-embedding|text-moderation|omni-moderation|dall-e|tts-|whisper-|sora-|gpt-image|gpt-realtime|gpt-audio)|-(?:transcribe|realtime-preview|tts)(?:-|$)/.test(id)) continue;
      ids.add(id);
    }
    if (gemini && data.nextPageToken) url.searchParams.set("pageToken",data.nextPageToken);
    else if (anthropic && data.has_more && data.last_id) url.searchParams.set("after_id",data.last_id);
    else break;
  }
  return [...ids];
}

async function callOpenAICompatible(route, messages) {
  const base = getProviderUrl(route).toString();
  const url = endpoint(base, "/chat/completions");
  const headers = { "content-type": "application/json" };
  if (route.apiKey) headers.authorization = `Bearer ${route.apiKey}`;
  if (route.provider === "OpenRouter") {
    headers["http-referer"] = "https://studio.codlyio.com";
    headers["x-title"] = "Codly Office";
  }
  const signal = route.signal || AbortSignal.timeout(50_000);
  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({ model: route.model, messages }),
    redirect: "error",
    signal
  });
  let rejected;
  if (route.provider === "OpenAI-compatible" && new URL(url).origin === "https://api.openai.com" && [400,404,422].includes(response.status)) {
    rejected = await response.json().catch(() => ({}));
    const message = String(rejected?.error?.message || "");
    const rejectedEndpoint = /not (?:a chat model|supported|compatible)|does(?: not|n't) support|only (?:supported|available|works)|requires? (?:the )?responses api/i.test(message);
    const endpointMentioned = /chat[ /]+completions|\bv1\/responses\b|\bresponses api\b/i.test(message);
    const anotherEndpoint = /v1\/(?:completions|audio|images|embeddings)\b/i.test(message);
    const param = rejected?.error?.param;
    if ((!param || param === "model") && rejectedEndpoint && endpointMentioned && !anotherEndpoint && rejected?.error?.code !== "insufficient_quota") {
      const result = await fetch("https://api.openai.com/v1/responses", {
        method:"POST", headers, redirect:"error", signal,
        body:JSON.stringify({model:route.model,input:messages,store:false})
      });
      const data = await readProviderResponse(result);
      const content = (data.output || []).filter(item => item.type === "message" && item.role === "assistant")
        .flatMap(item => item.content || []).filter(part => part.type === "output_text").map(part => part.text).join("\n");
      if (!content.trim()) throw new Error("The provider returned an empty response.");
      return {text:content,usage:data.usage || null};
    }
  }
  const data = await readProviderResponse(response,rejected);
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) throw new Error("The provider returned an empty response.");
  return { text: content, usage: data.usage || null };
}

async function callAnthropic(route, messages) {
  const base = getProviderUrl(route);
  const url = endpoint(base, /\/v1\/?$/.test(base.pathname) ? "/messages" : "/v1/messages");
  const system = messages.filter((message) => message.role === "system").map((message) => message.content).join("\n\n");
  const conversation = messages.filter((message) => message.role !== "system");
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": route.apiKey,
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify({ model: route.model, max_tokens: 3000, system, messages: conversation }),
    redirect: "error",
    signal: route.signal || AbortSignal.timeout(50_000)
  });
  const data = await readProviderResponse(response);
  const content = Array.isArray(data.content) ? data.content.filter((item) => item.type === "text").map((item) => item.text).join("\n") : "";
  if (!content.trim()) throw new Error("The provider returned an empty response.");
  return { text: content, usage: data.usage || null };
}

async function callGemini(route, messages) {
  const base = getProviderUrl(route);
  const prefix = base.pathname.replace(/\/+$/, "");
  const versioned = /\/v1(?:beta|alpha)?$/.test(prefix) ? prefix : `${prefix}/v1beta`;
  const model = route.model.replace(/^models\//, "");
  base.pathname = `${versioned}/models/${encodeURIComponent(model)}:generateContent`;
  const system = messages.filter((message) => message.role === "system").map((message) => message.content).join("\n\n");
  const contents = messages.filter((message) => message.role !== "system").map((message) => ({
    role: message.role === "assistant" ? "model" : "user",
    parts: [{ text: message.content }]
  }));
  const payload = { contents };
  if (system) payload.systemInstruction = { parts: [{ text: system }] };
  const response = await fetch(base, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": route.apiKey },
    body: JSON.stringify(payload),
    redirect: "error",
    signal: route.signal || AbortSignal.timeout(50_000)
  });
  const data = await readProviderResponse(response);
  const content = data?.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("") || "";
  if (!content.trim()) throw new Error("The provider returned an empty response.");
  return { text: content, usage: data.usageMetadata || null };
}

export async function callModel(route, messages) {
  if (!route.model) throw Object.assign(new Error("Choose a model ID in this employee's profile."), { status: 400 });
  if (!route.apiKey && !localProviders.has(route.provider)) {
    throw Object.assign(new Error("Add an API key for this provider in the employee profile."), { status: 400 });
  }
  if (route.provider === "Anthropic") return callAnthropic(route, messages);
  if (route.provider === "Google Gemini") return callGemini(route, messages);
  return callOpenAICompatible(route, messages);
}

