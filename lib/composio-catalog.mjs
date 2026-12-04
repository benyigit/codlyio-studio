import { createHash } from 'node:crypto';
import { fail } from './composio-service.mjs';

export const integrationToolkits = {
  Instagram:'instagram', Facebook:'facebook', Gmail:'gmail', 'Google Calendar':'googlecalendar',
  'Google Drive':'googledrive', 'Google Sheets':'googlesheets', GitHub:'github', 'Meta Ads':'metaads',
  'Google Ads':'googleads', 'Google Analytics':'google_analytics', Notion:'notion', Slack:'slack',
  HubSpot:'hubspot', LinkedIn:'linkedin', YouTube:'youtube', TikTok:'tiktok', 'TikTok Ads':'tiktok_ads', Pinterest:'pinterest',
  Trello:'trello', Shopify:'shopify', Figma:'figma', Bluesky:'bluesky', Tumblr:'tumblr'
};
const oauth = scheme => /^oauth[12]$/i.test(scheme);
let cached;

async function readCatalog(api, overrides) {
  const optional = ['bluesky','tumblr'];
  const slugs = Object.values(integrationToolkits).filter(slug => !optional.includes(slug));
  const configPath = 'auth_configs?' + new URLSearchParams({show_disabled:'false', limit:'200'});
  const [toolkits, configList, optionalToolkits] = await Promise.all([
    api.request('toolkits/multi', {toolkits:slugs, limit:slugs.length}),
    readConfigs(api, configPath).catch(() => null),
    api.request('toolkits/multi',{toolkits:optional,limit:optional.length}).catch(() => null)
  ]);
  if (!Array.isArray(toolkits?.items)) fail('The app catalog is temporarily unavailable.',503);
  const bySlug = new Map([...toolkits.items,...(optionalToolkits?.items || [])].map(row => [String(row.slug).toLowerCase(), row]));
  const routes = {};
  for (const [name, slug] of Object.entries(integrationToolkits)) {
    const toolkit = bySlug.get(slug);
    const override = overrides[name];
    const configs = (configList || []).filter(c => c.slug === slug);
    const custom = configs.filter(c => c.custom);
    const managed = (toolkit?.composio_managed_auth_schemes || []).some(oauth);
    // Explicit administrator selection takes precedence. Never attach a token-based
    // or disabled config to a one-click OAuth flow or pick between multiple apps.
    if (override) {
      const config = configs.find(c => c.id === override);
      routes[name] = config ? {status:'ready', id:config.id} : {status: configList ? 'setup' : 'unknown'};
    } else if (custom.length === 1) {
      routes[name] = {status:'ready', id:custom[0].id};
    } else if (managed) {
      routes[name] = {status:'ready', slug};
    } else {
      routes[name] = {status: !toolkit ? 'unavailable' : configList ? 'setup' : 'unknown'};
    }
  }
  return routes;
}

async function readConfigs(api, path) {
  const configs = [];
  let cursor;
  const seen = new Set();
  do {
    const current = await api.request(path + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
    if (!Array.isArray(current?.items)) fail('Could not read application OAuth settings.',503);
    for (const c of current.items) {
      const asksForKey = (c.expected_input_fields || []).some(field => field.required && field.user_visible !== false && field.is_secret);
      if (c.status === 'ENABLED' && oauth(c.auth_scheme) && !asksForKey && c.toolkit?.slug && c.id) {
        configs.push({id:c.id, slug:c.toolkit.slug.toLowerCase(), custom:c.type === 'custom'});
      }
    }
    cursor = current.next_cursor;
    if (cursor && (seen.has(cursor) || seen.size >= 9)) fail('Could not read application OAuth settings.',503);
    seen.add(cursor);
  } while (cursor);
  return configs;
}

export function connectionCatalog(api, overrides, key, cache=true) {
  if (!cache) return readCatalog(api, overrides);
  const signature = createHash('sha256').update(key).update(JSON.stringify(overrides)).digest('hex');
  if (cached?.signature === signature && cached.until > Date.now()) return cached.value;
  const record = {signature, until:Date.now()+60_000, value:readCatalog(api, overrides)};
  cached = record;
  record.value.catch(() => { if (cached === record) cached = undefined; });
  return record.value;
}
