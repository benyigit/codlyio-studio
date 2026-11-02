import {handleActions} from '../lib/actions-handler.mjs';
import {composioUserId} from '../lib/composio-service.mjs';
const rows=new Map();
const store={get:async id=>rows.get(id),list:async run=>[...rows.values()].filter(r=>!run||r.run_id===run).reverse(),insert:async r=>{const v={...r,created_at:new Date().toISOString()};rows.set(v.id,v);return structuredClone(v);},transition:async(id,from,patch)=>{const row=rows.get(id);if(!row||row.status!==from)return null;Object.assign(row,patch);return structuredClone(row);}};
export function fixtureActions(request){return handleActions(request,{
 apiKey:'fixture-only-secret',store,authorize:async()=>({id:'fixture',workspace:{},budgets:{}}),
 composio:{accounts:async()=>[{id:'ca_fixture',toolkit:'gmail',status:'ACTIVE',alias:'Test hesabı'}],session:async()=>({session_id:'trs_fixture'}),request:async(path)=>{
  if(path.endsWith('/search'))return {tool_schemas:{GMAIL_CREATE_EMAIL_DRAFT:{tool_slug:'GMAIL_CREATE_EMAIL_DRAFT',toolkit:'gmail',input_schema:{type:'object',properties:{recipient:{type:'string'},body:{type:'string'}},required:['recipient','body']}}}};
  if(path.endsWith('/execute'))return {result_type:'completed',data:{draftId:'fixture-draft-123',note:'Test fixture only. No email was sent.'}};
  return {config:{user_id:composioUserId('fixture','workspace-test')}};
 }},
 callModel:async(route,messages)=>({text:JSON.stringify(messages[0].content.includes('fixture-draft-123')?{type:'complete',text:'Test servisinde taslak oluşturuldu: fixture-draft-123. Gerçek e-posta gönderilmedi.'}:{type:'action',summary:'Test hesabında toplantı daveti taslağı oluşturulacak. Gerçek e-posta gönderilmez.',toolSlug:'GMAIL_CREATE_EMAIL_DRAFT',accountId:'ca_fixture',arguments:{recipient:'fixture@example.invalid',body:'Lansman toplantısı için taslak davet.'}}),usage:{total_tokens:50}})
 });}
