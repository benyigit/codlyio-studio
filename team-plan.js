export function parseTeamPlan(rawText, employees, id = crypto.randomUUID()) {
  const raw=String(rawText||'').trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
  let plan;try {plan=JSON.parse(raw);}catch {try {plan=JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1));}catch {throw new Error('Manager did not return a readable plan. Please try again.');}}
  if(!Array.isArray(plan?.tasks) || !plan.tasks.length || plan.tasks.length>12) throw new Error('The plan must contain between 1 and 12 tasks.');
  const tasks=plan.tasks.map((item,index)=>{
    if (!item || typeof item !== 'object') throw new Error('Every step needs a title and an existing employee.');
    const assignee=String(item.assigneeId || item.assignee || '').trim().toLowerCase();
    const person=employees.find(p=>p.id.toLowerCase()===assignee || p.name.toLowerCase()===assignee);
    if(!person || !String(item.title||'').trim()) throw new Error('Every step needs a title and an existing employee.');
    const dependencies=item.dependsOn === undefined ? (index?[index]:[]) : item.dependsOn;
    if(!Array.isArray(dependencies) || dependencies.some(n=>!Number.isInteger(n) || n<1 || n>index)) throw new Error('Task dependencies must refer to earlier steps.');
    const advisor=employees.find(e=>e.id===item.preferredPeerId && e.id!==person.id);
    return {...(advisor?{preferredPeerId:advisor.id}:{}),id:'task-'+id+'-'+index,title:String(item.title).trim().slice(0,240),deliverable:String(item.deliverable||item.title).slice(0,1200),assigneeId:person.id,assignee:person.name,department:person.department,dependsOn:[...new Set(dependencies)].map(n=>'task-'+id+'-'+(n-1)),capability:taskCapability(item),searchQuery:String(item.searchQuery||'').trim().slice(0,360),useConnections:item.useConnections===true,status:'Planned',output:'',error:''};
  });
  return {summary:String(plan.summary||'').slice(0,1600),tasks};
}
export function unfinishedDependencies(task, tasks) { return (task.dependsOn || []).filter(id=>!tasks.some(t=>t.id===id && t.status==='Done')); }
const capabilities = new Set(['text', 'site-audit', 'source-research', 'connected-action', 'browser-check', 'browser-test']);

export function taskCapability(task) {
  if (capabilities.has(task?.capability) && task.capability !== 'text') return task.capability;
  if (task?.useConnections === true) return 'connected-action';
  const normalize = value => String(value || '').toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');
  const title = normalize(task?.title);
  // Writing a test plan, send-ready email or research brief is itself a text deliverable.
  const sends = /^(publish|post|upload|send|schedule)\b/.test(title) ||
    /\b(yayinla\w*|gonder\w*|paylas\w*|yukle\w*)$/.test(title);
  if (sends && /\b(instagram\w*|tiktok\w*|pinterest\w*|bluesky\w*|tumblr\w*|facebook\w*|github\w*|gmail\w*|e-?mail\w*|e-posta\w*|gonderi\w*|reels?\w*|post|tweet|campaign|kampanya\w*|calendar|takvim\w*)\b/.test(title)) return 'connected-action';
  const draft = /^(draft|outline|sketch|summari[sz]e|brainstorm)\b/.test(title) ||
    /\b(taslak\w*|ozetle\w*|fikir\w*|test (?:plan\w*|senaryo\w*|cases?))\b/.test(title) ||
    /^(write|prepare)\b.*\b(brief|plan|proposal|draft|template)\b/.test(title) ||
    /^(read|review)\b.*\b(brief|notes|material)\b.*\bsummari[sz]e\b/.test(title);
  if (draft) return 'text';
  const intent = task?.capability === 'text' ? title : normalize([task?.title, task?.deliverable].filter(Boolean).join(' '));
  const page = /\b(web\s?(?:site|page)\w*|site\w*|homepage|home page|ana sayfa\w*|landing page|seo|lighthouse)\b/.test(intent);
  const check = /\b(audit\w*|qa|quality assurance|seo|denet\w*|kontrol\w*|hata\w*|bug\w*|error\w*|issue\w*)\b/.test(intent);
  const browserFlow = /\b(checkout|sepet\w*|odeme\w*|add to cart|sign[ -]?in|login|giris\w*|button\w*|buton\w*|tikla(?!ma)\w*|click\w*)\b/.test(intent);
  const runTest = /\b(test et\w*|dene\w*|dogrula\w*|run|verify|exercise|execute|try|click|tikla(?!ma)\w*)\b/.test(intent);
  if (/\b(browser|chromium|chrome|tarayici\w*)\b/.test(intent) && /\b(render\w*|page load|dom|script error\w*|acilis\w*|yuklen\w*)\b/.test(intent) && !browserFlow) return 'browser-check';
  if (browserFlow && runTest && !/\b(test (?:plan|cases|senaryo\w*)|draft|taslak|outline)\b/.test(intent)) return 'browser-test';
  if (page && check) return 'site-audit';
  if (/\b(research\w*|investigat\w*|market study|source review|arastir\w*)\b/.test(intent)) return 'source-research';
  if (task?.capability !== 'text' && /\b(compare|incele\w*|karsilastir\w*)\b/.test(intent)) return 'source-research';
  return 'text';
}

function publicSource(value) {
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port && url.port !== '443' ||
        !url.hostname.includes('.') || /^[\d.]+$/.test(url.hostname)) return '';
    url.hash = '';
    return url.toString();
  } catch { return ''; }
}

export function parseSourceInput(value, limit) {
  const parts = String(value || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length || parts.length > limit) return [];
  const urls = parts.map(part => /^https:\/\//i.test(part) && part.length <= 2048 ? publicSource(part) : '');
  return urls.every(Boolean) ? [...new Set(urls)] : [];
}

function taskSources(task, goal, limit) {
  if (Array.isArray(task?.sourceUrls) && task.sourceUrls.length) {
    return parseSourceInput(task.sourceUrls.join(' '), limit);
  }
  const text = [task?.title, task?.deliverable, goal?.title].filter(Boolean).join(' ');
  const matches = text.match(/https?:\/\/[^\s<>"']+|\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?::\d+)?(?:\/[^\s<>"']*)?/gi) || [];
  const urls = matches.map(item => publicSource(item.replace(/[),.!?;:]+$/, ''))).filter(Boolean);
  return [...new Set(urls)].slice(0, limit);
}

export function resolveWebsiteAuditTarget(task, goal) {
  return taskCapability(task) === 'site-audit' ? taskSources(task, goal, 1)[0] || '' : '';
}
export function resolveBrowserTarget(task, goal) {
  return taskCapability(task) === 'browser-check' ? taskSources(task, goal, 1)[0] || '' : '';
}
export function resolveResearchTargets(task, goal) {
  return taskCapability(task) === 'source-research' ? taskSources(task, goal, 3) : [];
}

export function browserObservation(value) {
  if (!value || !['passed','issue'].includes(value.outcome) || typeof value.note !== 'string' || !value.note.trim() ||
      value.note.length > 2500 || typeof value.observedAt !== 'string' || !Number.isFinite(Date.parse(value.observedAt))) return null;
  const [url] = parseSourceInput(value.url, 1);
  if (!url) return null;
  return {kind:'user-observation', verified:false, url, observedAt:value.observedAt, outcome:value.outcome, note:value.note.trim()};
}

export function researchQuery(task) {
  return String(task.searchQuery || task.title || '').trim().split(/\s+/).slice(0, 60).join(' ').slice(0, 360);
}
export function completedOutputs(state) {
  return (state.tasks||[]).filter(task=>task.status==='Done' && task.output);
}
export function outputEvidenceKind(task) {
  const evidence=task?.evidence;
  if(evidence?.kind==='provider-receipt' && evidence.confirmed===true) return 'provider-receipt';
  if(evidence?.kind==='source-synthesis' && Array.isArray(evidence.sources) && evidence.sources.length) return 'source-synthesis';
  if(evidence?.kind==='browser-observation' && evidence.engine==='Chromium' && evidence.metrics && typeof evidence.observedAt==='string') return 'browser-observation';
  if(evidence?.kind==='user-observation' && browserObservation(evidence)) return 'user-observation';
  if(evidence?.kind==='model-generated') return 'model-generated';
  if(evidence?.method==='Direct HTTPS HTML inspection' && typeof evidence.url==='string' && typeof evidence.observedAt==='string') return 'source-observation';
  return 'unverified';
}
export function reviewEvidence(task) {
  const kind = outputEvidenceKind(task);
  const evidence = task.evidence;
  switch (kind) {
    case 'source-observation': return 'Direct HTML observation: ' + evidence.url + ' at ' + evidence.observedAt;
    case 'source-synthesis': return 'AI interpretation of retrieved sources: ' + evidence.sources.map(source => source.url).join(', ');
    case 'browser-observation': return 'Isolated Chromium page-load observation: ' + evidence.url + ' at ' + evidence.observedAt;
    case 'user-observation': return 'Test observed by a user, recorded at ' + evidence.observedAt + ': ' + evidence.url;
    case 'provider-receipt': return 'External operation confirmed by the connected provider.';
    case 'model-generated': return 'AI-generated; not independently verified.';
    default: return 'No verified source evidence attached.';
  }
}

export function usageTokens(usage) {
  return Number(usage?.total_tokens ?? usage?.totalTokenCount ?? (Number(usage?.input_tokens||0)+Number(usage?.output_tokens||0))) || 0;
}

// Only recognize two explicitly labeled periods with plain integer counts from the user's brief.
export function verifiedBriefMetrics(brief) {
  const source = String(brief || '').normalize('NFC');
  const tr = /\b(geçen hafta|bu hafta)\s*:?\s*(\d{1,12})\s+tıklama\s*(?:,\s*|ve\s+)(\d{1,12})\s+satış(?:\s*(?:,\s*|ve\s+)(\d{1,12})\s+gösterim)?(?![\p{L}\p{N}])/giu;
  const en = /\b(last week|this week)\s*:?\s*(\d{1,12})\s+clicks\s*(?:,\s*|and\s+)(\d{1,12})\s+sales(?:\s*(?:,\s*|and\s+)(\d{1,12})\s+impressions)?(?![\p{L}\p{N}])/giu;
  let matches = [...source.matchAll(tr)];
  const turkish = matches.length > 0;
  if (!turkish) matches = [...source.matchAll(en)];
  if (matches.length !== 2) return '';
  const periods = new Map(matches.map(([, label, clicks, sales, impressions]) =>
    [label.toLowerCase(), { clicks: Number(clicks), sales: Number(sales), impressions: impressions === undefined ? null : Number(impressions) }]));
  const before = periods.get(turkish ? 'geçen hafta' : 'last week');
  const after = periods.get(turkish ? 'bu hafta' : 'this week');
  if (!before || !after) return '';
  const pct = value => String(Number(value.toFixed(4)));
  const line = (name, numerator, denominator) => {
    if (before[denominator] === null || after[denominator] === null || !before[denominator] || !after[denominator]) {
      return name + (turkish ? ': hesaplanamadı (payda eksik veya sıfır).' : ': unavailable (missing or zero denominator).');
    }
    const a = 100 * before[numerator] / before[denominator];
    const b = 100 * after[numerator] / after[denominator];
    const relative = a === 0 ? (turkish ? 'hesaplanamadı' : 'unavailable') : pct((b - a) / a * 100) + '%';
    return `${name}: ${before[numerator]}/${before[denominator]} = ${pct(a)}% → ${after[numerator]}/${after[denominator]} = ${pct(b)}% · Δ ${pct(b - a)} ${turkish ? 'yüzde puanı · göreli değişim' : 'percentage points · relative change'} ${relative}`;
  };
  return [
    turkish ? 'Brifteki verilerden hesaplanan metrikler (geçen hafta → bu hafta)' : 'Metrics calculated from the brief (last week → this week)',
    line(turkish ? 'Satış/tıklama dönüşüm oranı' : 'Click-to-sale conversion rate', 'sales', 'clicks'),
    line('CTR', 'clicks', 'impressions')
  ].join('\n');
}

export function reportedCostMicros(calls) {
  if (!calls.length || calls.some(call => !Number.isSafeInteger(call.costMicros) || call.costMicros < 0)) return null;
  return calls.reduce((sum,call) => sum + call.costMicros, 0);
}
