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
  return url;
}

function endpoint(baseUrl, suffix) {
  const url = new URL(baseUrl);
  const basePath = url.pathname.replace(/\/+$/, "");
  if (basePath.endsWith(suffix)) return url.toString();
  url.pathname = `${basePath}${suffix}`.replace(/\/+/g, "/");
  return url.toString();
}

async function readProviderResponse(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data?.error?.message || data?.message || `Provider returned HTTP ${response.status}.`;
    throw Object.assign(new Error(String(message).slice(0, 800)), { status: 502 });
  }
  return data;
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
  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({ model: route.model, messages, temperature: 0.2 }),
    redirect: "error",
    signal: route.signal || AbortSignal.timeout(50_000)
  });
  const data = await readProviderResponse(response);
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) throw new Error("The provider returned an empty response.");
  return { text: content, usage: data.usage || null };
}

async function callAnthropic(route, messages) {
  const base = getProviderUrl(route).toString();
  const url = endpoint(base, "/v1/messages");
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
  base.pathname = `${prefix}/v1beta/models/${encodeURIComponent(route.model)}:generateContent`.replace(/\/+/g, "/");
  base.searchParams.set("key", route.apiKey);
  const system = messages.filter((message) => message.role === "system").map((message) => message.content).join("\n\n");
  const contents = messages.filter((message) => message.role !== "system").map((message) => ({
    role: message.role === "assistant" ? "model" : "user",
    parts: [{ text: message.content }]
  }));
  const payload = { contents, generationConfig: { temperature: 0.2 } };
  if (system) payload.systemInstruction = { parts: [{ text: system }] };
  const response = await fetch(base, {
    method: "POST",
    headers: { "content-type": "application/json" },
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

