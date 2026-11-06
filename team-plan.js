export function parseTeamPlan(rawText, employees, id = crypto.randomUUID()) {
  const raw=String(rawText||'').trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
  let plan;try {plan=JSON.parse(raw);}catch {try {plan=JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1));}catch {throw new Error('Manager did not return a readable plan. Please try again.');}}
  if(!Array.isArray(plan?.tasks) || !plan.tasks.length || plan.tasks.length>16) throw new Error('The plan must contain between 1 and 16 tasks.');
  const tasks=plan.tasks.map((item,index)=>{
    const assignee=String(item.assigneeId || item.assignee || '').trim().toLowerCase();
    const person=employees.find(p=>p.id.toLowerCase()===assignee || p.name.toLowerCase()===assignee);
    if(!person || !String(item.title||'').trim()) throw new Error('Every step needs a title and an existing employee.');
    const dependencies=item.dependsOn === undefined ? (index?[index]:[]) : item.dependsOn;
    if(!Array.isArray(dependencies) || dependencies.some(n=>!Number.isInteger(n) || n<1 || n>index)) throw new Error('Task dependencies must refer to earlier steps.');
    return {id:'task-'+id+'-'+index,title:String(item.title).trim().slice(0,240),deliverable:String(item.deliverable||item.title).slice(0,1200),assigneeId:person.id,assignee:person.name,department:person.department,dependsOn:[...new Set(dependencies)].map(n=>'task-'+id+'-'+(n-1)),useConnections:item.useConnections===true,status:'Planned',output:'',error:''};
  });
  return {summary:String(plan.summary||'').slice(0,1600),tasks};
}
export function unfinishedDependencies(task, tasks) { return (task.dependsOn || []).filter(id=>!tasks.some(t=>t.id===id && t.status==='Done')); }
export function resolveWebsiteAuditTarget(task, goal) {
  const taskIntent=String((task?.title||'')+' '+(task?.deliverable||'')).toLowerCase();
  if(!/\b(website|webpage|web page|homepage|home page|landing page|site|seo|lighthouse)\b/.test(taskIntent)||!/\b(audit|qa|quality assurance|seo|denetim\w*|kontrol\w*|hata\w*|bug\w*|error\w*|issue\w*)\b/.test(taskIntent))return '';
  const input=String((goal?.title||'')+' '+(task?.title||'')+' '+(task?.deliverable||''));
  const match=input.match(/https?:\/\/[^\s<>"']+|\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?::\d+)?(?:\/[^\s<>"']*)?/i);
  if(!match)return '';
  const value=match[0].replace(/[),.!?;:]+$/,'');
  try{
    const url=new URL(/^https?:\/\//i.test(value)?value:'https://'+value);
    if(url.protocol!=='https:'||url.username||url.password||url.port&&url.port!=='443'||!url.hostname.includes('.')||/^[\d.]+$/.test(url.hostname))return '';
    url.hash='';return url.toString();
  }catch{return '';}
}
export function resolveResearchTargets(task, goal) {
  const intent=String((task?.title||'')+' '+(task?.deliverable||'')).toLowerCase();
  if(!/\b(research|investigat\w*|compare|market study|source review|araştır\w*|incele\w*|karşılaştır\w*)\b/.test(intent))return [];
  const input=String((goal?.title||'')+' '+(task?.title||'')+' '+(task?.deliverable||''));
  const matches=input.match(/https?:\/\/[^\s<>"']+|\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?::\d+)?(?:\/[^\s<>"']*)?/gi)||[];
  const urls=[];
  for(const match of matches){
    const value=match.replace(/[),.!?;:]+$/,'');
    try{
      const url=new URL(/^https?:\/\//i.test(value)?value:'https://'+value);
      if(url.protocol!=='https:'||url.username||url.password||url.port&&url.port!=='443'||!url.hostname.includes('.')||/^[\d.]+$/.test(url.hostname))continue;
      url.hash='';const normalized=url.toString();if(!urls.includes(normalized))urls.push(normalized);
      if(urls.length===3)break;
    }catch{}
  }
  return urls;
}
export function completedOutputs(state) {
  return (state.tasks||[]).filter(task=>task.status==='Done' && task.output);
}
export function outputEvidenceKind(task) {
  const evidence=task?.evidence;
  if(evidence?.kind==='provider-receipt' && evidence.confirmed===true) return 'provider-receipt';
  if(evidence?.kind==='source-synthesis' && Array.isArray(evidence.sources) && evidence.sources.length) return 'source-synthesis';
  if(evidence?.kind==='model-generated') return 'model-generated';
  if(evidence?.method==='Direct HTTPS HTML inspection' && typeof evidence.url==='string' && typeof evidence.observedAt==='string') return 'source-observation';
  return 'unverified';
}
export function usageTokens(usage) {
  return Number(usage?.total_tokens ?? usage?.totalTokenCount ?? (Number(usage?.input_tokens||0)+Number(usage?.output_tokens||0))) || 0;
}
