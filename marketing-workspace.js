// Provider results stay in the action ledger. Workspace plans contain editorial data only.
export const postChannels = Object.freeze({facebook:'Facebook', instagram:'Instagram', pinterest:'Pinterest', tiktok:'TikTok', linkedin:'LinkedIn'});
export const reportingChannels = Object.freeze({metaads:'Meta Ads',googleads:'Google Ads',google_analytics:'Google Analytics',tiktok_ads:'TikTok Ads',instagram:'Instagram',facebook:'Facebook',pinterest:'Pinterest',tiktok:'TikTok',linkedin:'LinkedIn'});
const reportingTools = /(?:INSIGHTS|ANALYTICS|METRICS|STATISTICS|REPORT|PERFORMANCE)/;
const readVerb = /_(?:GET|LIST|READ|FETCH|QUERY|RUN|SEARCH)_/;
const metricNames = new Set(['impressions','reach','clicks','spend','conversions','views','likes','comments','shares','engagement','engagements','sessions','activeusers','totalusers','screenpageviews','adclicks','adimpressions','conversionsvalue','costmicros']);
const publishTools = {
  facebook: /_(?:CREATE|PUBLISH)_(?:A_|NEW_)?(?:PAGE_)?(?:(?:MULTI_PHOTO|PHOTO|VIDEO|FEED)_)?POST$/,
  instagram: /_(?:CREATE_POST|PUBLISH_(?:IG_|INSTAGRAM_)?(?:MEDIA|POST|REEL)|(?:IG_USER_)?MEDIA_PUBLISH|POST_IG_USER_MEDIA_PUBLISH)$/,
  linkedin: /_(?:CREATE_LINKED_IN_POST|CREATE_ARTICLE_OR_URL_SHARE|CREATE_VIDEO_POST)$/,
  pinterest: /_(?:CREATE|PUBLISH)_(?:A_|NEW_)?PIN$/,
  tiktok: /_(?:PUBLISH|DIRECT_POST)_(?:A_)?(?:VIDEO|PHOTO|CONTENT)$/
};

export function inZone(iso, timeZone) {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23'
  }).formatToParts(date);
  const p = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute;
}

export function scheduledInstant(value, zone) {
  if (!value) return '';
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new RangeError('invalid-time');
  const target = Date.parse(value+':00Z');
  if (!Number.isFinite(target) || !new Date(target).toISOString().startsWith(value+':')) throw new RangeError('invalid-time');
  // Sample both sides of a daylight-saving change and require an unambiguous wall time.
  const offsets = [-86400000,0,86400000].map(delta => {
    const sample = target+delta;
    return Date.parse(inZone(sample,zone)+':00Z')-sample;
  });
  const candidates = [...new Set(offsets)].map(offset => target-offset).filter(instant => inZone(instant,zone) === value);
  if (candidates.length !== 1) throw new RangeError('ambiguous-or-nonexistent-time');
  return new Date(candidates[0]).toISOString();
}

function providerArgs(action) {
  const args = action.arguments || {};
  return {...args,...(args.body && typeof args.body === 'object' ? args.body : {})};
}
function nativeSchedule(action) {
  const args = providerArgs(action);
  if (action.toolkit !== 'facebook' || ![false,'false'].includes(args.published)) return 0;
  const raw = args.scheduled_publish_time;
  if (typeof raw === 'number' || /^\d{9,10}$/.test(raw || '')) return Number(raw)*1000;
  if (typeof raw !== 'string' || !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)) return 0;
  return Date.parse(raw) || 0;
}

export function isReportAction(action) {
  if (!Object.hasOwn(reportingChannels,action.toolkit)) return false;
  const name = action.tool || '';
  if (action.toolkit === 'googleads' && /^GOOGLEADS_SEARCH(?:_STREAM|_GOOGLE_ADS)?$/.test(name)) return true;
  return readVerb.test(name) && reportingTools.test(name) && !/_(?:DELETE|UPDATE|CREATE|PUBLISH|MUTATE)_/.test(name);
}

export function isPublishAction(action) {
  return Boolean(publishTools[action.toolkit]?.test(action.tool || ''));
}

export function checkPostAction(post, action, now=Date.now()) {
  if (!post || post.channel !== action.toolkit) return 'The connected app does not match this post.';
  if (/^[A-Z]+_(?:GET|LIST|READ|FETCH|SEARCH)_/.test(action.tool || '')) return '';
  const planned = Date.parse(post.scheduledAt);
  if (planned > now) {
    if (isPublishAction(action) && nativeSchedule(action) === planned) return '';
    return 'The proposed tool must schedule this exact publication time with the provider. An immediate write is blocked.';
  }
  if (nativeSchedule(action)) return 'The proposed publication time no longer matches the plan.';
  if (action.toolkit==='facebook' && [false,'false'].includes(providerArgs(action).published)) return 'The proposed operation would keep this post unpublished.';
  if (isPublishAction(action)) return '';
  // Some providers require a media container before the final publish.
  if (action.toolkit === 'instagram' && /_(?:CREATE_MEDIA_CONTAINER|CREATE_IG_CONTAINER|CREATE_MEDIA|POST_IG_USER_MEDIA)$/.test(action.tool || '')) return '';
  return 'This tool cannot be used to publish an editorial post.';
}

function dataObjects(result) {
  let data = result?.data;
  const list = [];
  for (let i=0; i<5 && data && typeof data === 'object' && !Array.isArray(data); i++) {
    list.push(data);
    data = data.data;
  }
  return list;
}
export function publicationReceipt(action) {
  if (action?.status !== 'done' || action.result?.result_type !== 'completed' || !isPublishAction(action)) return null;
  const args = providerArgs(action);
  if (action.toolkit === 'facebook' && [false,'false'].includes(args.published) && !nativeSchedule(action)) return null;
  for (const data of dataObjects(action.result).reverse()) {
    const id = data.post_urn || data.urn || data.post_id || data.publish_id || data.pin_id || data.media_id || data.id || data.uri;
    if ((typeof id !== 'string' && typeof id !== 'number') || !String(id).trim()) continue;
    const at = nativeSchedule(action);
    return {reference:String(id).slice(0,350), scheduledAt:at ? new Date(at).toISOString() : '', at:action.updatedAt || action.createdAt,
      // A TikTok publish ID acknowledges submission. Delivery requires a later status query.
      status:at ? 'scheduled' : action.toolkit === 'tiktok' ? 'submitted' : 'published'};
  }
  return null;
}

export function metricObservations(action) {
  if (action?.status !== 'done' || action.result?.result_type !== 'completed' || !isReportAction(action)) return [];
  const rows = [];
  function metric(name, value, context) {
    if (!metricNames.has(String(name || '').toLowerCase().replace(/_/g,''))) return;
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return;
    if (!Number.isFinite(Number(value))) return;
    rows.push({name, value:Number(value), context});
  }
  function visit(node, context, depth) {
    if (!node || typeof node !== 'object' || depth > 7 || rows.length>=200) return;
    if (Array.isArray(node)) { for (const row of node.slice(0,200)) visit(row,context,depth+1); return; }
    const scope = [node.campaign_name || node.campaign_id || node.ad_name, node.date_start || node.date, node.date_stop, node.account_currency || node.currency].filter(Boolean).join(' · ') || context;
    if (Array.isArray(node.metricHeaders) && Array.isArray(node.rows)) {
      for (const row of node.rows.slice(0,200)) (row.metricValues || []).forEach((entry,i) => metric(node.metricHeaders[i]?.name,entry?.value,(row.dimensionValues || []).map(d=>d.value).join(' · ') || scope));
      return;
    }
    if (node.name && Array.isArray(node.values)) {
      for (const observation of node.values.slice(0,200)) metric(node.name,observation?.value,observation?.end_time || scope);
      return;
    }
    for (const [name,value] of Object.entries(node)) {
      if (['arguments','request','metadata','paging','headers'].includes(name)) continue;
      if (value && typeof value === 'object') visit(value,scope,depth+1);
      else metric(name,value,scope);
    }
  }
  visit(action.result.data,'',0);
  return rows.slice(0,200);
}
