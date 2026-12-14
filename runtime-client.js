import { isDeviceProvider, deviceBaseUrl, listDeviceModels, chatWithDevice } from './device-model-client.js';

// Keys for device and local-runtime routes exist in memory only.
export function createRuntimeClient({getContext, getToken, getEmployeeRoute, fetcher=fetch, onUsage=()=>{}, storage}) {
  const routes = new Map();
  const deviceRoutes = new Map();
  let generation = 0;
  let runtimeMode = 'cloud';
  const scope = ctx => JSON.stringify([ctx.userId, ctx.workspaceId]);
  if (storage === undefined) {
    try { storage = globalThis.window?.localStorage; } catch { /* Browser storage is optional. */ }
  }

  function savedDevices(ctx) {
    const bucket = scope(ctx);
    if (!deviceRoutes.has(bucket)) {
      const entries = new Map();
      try {
        const saved = JSON.parse(storage?.getItem('codly-device-routes:' + bucket) || '[]');
        for (const r of saved) {
          if (/^staff-\d+$/.test(r.employeeId) && isDeviceProvider(r.provider) && typeof r.model === 'string' && r.model.trim()) {
            entries.set(r.employeeId, {employeeId:r.employeeId, provider:r.provider, model:r.model, baseUrl:deviceBaseUrl(r.provider,r.baseUrl,true), requiresKey:r.requiresKey === true});
          }
        }
      } catch { /* Ignore invalid or unavailable browser storage. */ }
      deviceRoutes.set(bucket, entries);
    }
    return deviceRoutes.get(bucket);
  }

  function saveDevices(ctx, entries) {
    const metadata = [...entries.values()].map(({employeeId, provider, model, baseUrl, requiresKey}) =>
      ({employeeId, provider, model, baseUrl, requiresKey}));
    try { storage?.setItem('codly-device-routes:' + scope(ctx), JSON.stringify(metadata)); } catch { /* Works for this tab. */ }
  }

  function summary(route) {
    const {apiKey, ...rest} = route;
    return {...rest, keyConfigured:Boolean(apiKey)};
  }

  function selectedDevice(route) {
    if (!route || !getEmployeeRoute) return route;
    const profile = getEmployeeRoute(route.employeeId);
    if (profile?.provider === route.provider && profile.model === route.model &&
        deviceBaseUrl(profile.provider, profile.baseUrl, true) === route.baseUrl) return route;
  }

  async function request(path, payload, signal) {
    const ctx = getContext();
    const bucket = scope(ctx);
    const epoch = generation;
    function checkScope() {
      if (generation !== epoch || scope(getContext()) !== bucket) throw new Error('Workspace changed. Please retry.');
    }
    // Restoration is limited to routes explicitly connected on this browser.
    const devices = savedDevices(ctx);
    const previous = devices.get(payload?.employeeId);
    const activeDevice = selectedDevice(previous);
    const routeKey = bucket + ':' + payload?.employeeId;

    async function studioRequest(target, body, method) {
      const token = await getToken();
      checkScope();
      const response = await fetcher(target, {method, headers:{
        ...(body ? {'content-type':'application/json'} : {}), ...(token ? {authorization:'Bearer ' + token} : {})
      }, body:body ? JSON.stringify({...body, workspaceId:ctx.workspaceId, ...(runtimeMode === 'local' && target === '/api/chat' ? {deviceBudget:ctx.deviceBudget} : {})}) : undefined, signal});
      const data = await response.json().catch(() => ({}));
      checkScope();
      if (!response.ok) throw Object.assign(new Error(data.error || 'Runtime request failed.'), {status:response.status});
      return data;
    }

    async function deviceChat(route, messages) {
      if (runtimeMode !== 'local') return chatWithDevice(route, messages, fetcher, signal);
      if (route.requiresKey && !route.apiKey) throw new Error('Enter this device model’s API token again in the employee settings.');
      return studioRequest('/api/chat', {employeeId:route.employeeId, route, messages}, 'POST');
    }

    if (path === '/api/local-models' || path === '/api/routes' && isDeviceProvider(payload?.provider)) {
      if (!/^staff-\d+$/.test(payload?.employeeId || '')) throw new Error('Choose a valid employee.');
      const baseUrl = deviceBaseUrl(payload.provider, payload.baseUrl, runtimeMode === 'local');
      const priorKey = previous?.provider === payload.provider && previous.baseUrl === baseUrl ? previous.apiKey : '';
      const apiKey = String(payload.apiKey || priorKey || '').trim();
      if (apiKey.length > 8000) throw new Error('The provider key is too long.');
      const route = {employeeId:payload.employeeId, provider:payload.provider, baseUrl, model:String(payload.model || '').trim(), requiresKey:Boolean(apiKey), apiKey};
      const models = runtimeMode === 'local'
        ? (await studioRequest('/api/local-models', route, 'POST')).models
        : await listDeviceModels(route, fetcher, signal);
      checkScope();
      if (path === '/api/local-models' || payload.operation === 'listModels') return {models};
      if (!route.model || !models.includes(route.model)) throw new Error('The local server did not list this model. Load a chat model and select its exact ID.');
      devices.set(route.employeeId, route);
      routes.delete(routeKey);
      saveDevices(ctx, devices);
      return {route:{...summary(route), deviceLocal:true}, persistent:false};
    }
    if (path === '/api/routes' && payload?.operation === 'listModels') {
      const saved = runtimeMode === 'local' ? routes.get(routeKey) : null;
      const sameTarget = saved?.provider === payload.provider &&
        saved?.baseUrl?.replace(/\/+$/, '') === payload.baseUrl?.replace(/\/+$/, '');
      const apiKey = payload.apiKey || (sameTarget ? saved?.apiKey : '') || '';
      return studioRequest(path, {...payload, apiKey}, 'POST');
    }
    if (path === '/api/routes' && payload?.clearKey && activeDevice) {
      activeDevice.apiKey = '';
      return {route:{...summary(activeDevice), deviceLocal:true}, persistent:false};
    }

    if (activeDevice && (path === '/api/chat' || path === '/api/actions' && payload.operation === 'prepare')) {
      if (path === '/api/actions') {
        const {employeeId, requestId, runId, intent, operation} = payload;
        const preparation = await studioRequest(path, {employeeId, requestId, runId, intent, operation, deviceProvider:activeDevice.provider}, 'POST');
        if (!preparation.deviceMessages) return preparation;
        let result;
        try {
          result = await deviceChat(activeDevice, preparation.deviceMessages);
          checkScope();
        } catch (error) {
          checkScope();
          await studioRequest(path, {operation:'cancel', actionId:requestId}, 'POST').catch(() => {});
          throw error;
        }
        const data = await studioRequest(path, {operation:'device-decision', requestId, employeeId, runId, ticket:preparation.ticket, signature:preparation.signature, decisionText:result.text}, 'POST');
        onUsage({...result, employeeId});
        return data;
      }
      const result = await deviceChat(activeDevice, payload.messages);
      checkScope();
      onUsage({...result, employeeId:payload.employeeId});
      return result;
    }

    if ((path === '/api/chat' || path === '/api/actions' && payload?.operation === 'prepare') &&
        isDeviceProvider(getEmployeeRoute?.(payload?.employeeId)?.provider)) throw new Error('Connect this employee’s local model on this device first.');

    let body = payload ? {...payload} : undefined;
    if (runtimeMode === 'local') {
      const saved = routes.get(routeKey);
      if (path === '/api/routes' && payload?.clearKey) {
        if (!saved) return {route:null};
        body = {...saved, apiKey:''};
      } else if (path === '/api/routes' && payload) {
        body.apiKey = payload.apiKey || (saved?.provider === payload.provider && saved?.baseUrl === payload.baseUrl ? saved.apiKey : '') || '';
      }
      if (path === '/api/chat' || path === '/api/actions' && payload?.operation === 'prepare') {
        if (!saved) throw new Error('Configure this employee’s model in this tab first.');
        body.route = {...saved};
      }
    }

    const workspaceQuery = !payload && (['/api/routes','/api/integrations','/api/actions'].includes(path) || path.startsWith('/api/runs'));
    const target = workspaceQuery ? path + (path.includes('?') ? '&' : '?') + 'workspaceId=' + encodeURIComponent(ctx.workspaceId) : path;
    const method = path === '/api/routes' && payload?.clearKey && runtimeMode === 'cloud' ? 'DELETE' : body ? 'POST' : 'GET';
    const data = await studioRequest(target, body, method);
    if (path === '/api/health') runtimeMode = data.mode || 'cloud';
    if (path === '/api/routes' && payload) {
      if (runtimeMode === 'local') {
        if (payload.clearKey) {
          const saved = routes.get(routeKey);
          if (saved) saved.apiKey = '';
          data.route = saved ? summary(saved) : null;
        } else routes.set(routeKey, {...body, baseUrl:data.route?.baseUrl || body.baseUrl});
      }
      if (!payload.clearKey && devices.delete(payload.employeeId)) saveDevices(ctx, devices);
    }
    if (path === '/api/routes' && !payload) {
      const normal = runtimeMode === 'local' ? [...routes].filter(([key]) => key.startsWith(bucket + ':')).map(([,route]) => summary(route)) : data.routes || [];
      const merged = new Map(normal.map(route => [route.employeeId, route]));
      for (const route of devices.values()) {
        if (selectedDevice(route)) merged.set(route.employeeId, {...summary(route), deviceLocal:true});
      }
      data.routes = [...merged.values()];
    }
    if (path === '/api/chat' || path === '/api/actions' && data.usage) onUsage({...data,employeeId:payload.employeeId});
    return data;
  }
  return {request, clear() { generation++; routes.clear(); deviceRoutes.clear(); }};
}
