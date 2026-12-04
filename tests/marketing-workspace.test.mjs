import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {handleActions,signAction} from '../lib/actions-handler.mjs';
import {scheduledInstant,inZone,checkPostAction,publicationReceipt,metricObservations} from '../marketing-workspace.js';

test('editorial wall times retain the workspace timezone across offsets and reject ambiguous DST',()=>{
  const date=scheduledInstant('2026-12-14T08:45','America/New_York');
  assert.equal(date,'2026-12-14T13:45:00.000Z');
  assert.equal(inZone(date,'Europe/Istanbul'),'2026-12-14T16:45');
  assert.equal(scheduledInstant('','UTC'),'');
  for(const value of ['2026-03-08T02:30','2026-11-01T01:30','2026-02-30T12:00']) {
    assert.throws(()=>scheduledInstant(value,'America/New_York'),RangeError);
  }
});

test('future publishing is channel-bound and must use the exact native schedule',()=>{
  const scheduledAt='2028-12-15T13:00:00.000Z', now=Date.parse('2028-12-01');
  const post={channel:'facebook',scheduledAt};
  const action={toolkit:'facebook',tool:'FACEBOOK_CREATE_POST',arguments:{published:false,scheduled_publish_time:Date.parse(scheduledAt)/1000}};
  assert.equal(checkPostAction(post,action,now),'');
  assert.match(checkPostAction(post,{...action,arguments:{published:true}},now),/immediate write/);
  assert.match(checkPostAction(post,{...action,toolkit:'pinterest'},now),/does not match/);
  assert.match(checkPostAction(post,{...action,tool:'FACEBOOK_DELETE_POST'},now),/blocked/);
  assert.equal(checkPostAction(post,{...action,tool:'FACEBOOK_LIST_PAGES'},now),'');
});

test('a successful publish needs an actual provider ID; drafts, reads, and uncertain operations never count as published',()=>{
  const base={toolkit:'facebook',tool:'FACEBOOK_CREATE_POST',status:'done',result:{result_type:'completed',data:{data:{post_id:'post_870'}}}};
  assert.equal(publicationReceipt(base).reference,'post_870');
  assert.equal(publicationReceipt(base).status,'published');
  assert.equal(publicationReceipt({...base,arguments:{published:false}}),null);
  assert.equal(publicationReceipt({...base,arguments:{published:false,scheduled_publish_time:1850000000}}).status,'scheduled');
  assert.equal(publicationReceipt({...base,tool:'FACEBOOK_GET_POST'}),null);
  assert.equal(publicationReceipt({...base,status:'proposed'}),null);
  assert.equal(publicationReceipt({...base,result:{result_type:'completed',data:{success:true}}}),null);
  assert.equal(publicationReceipt({...base,toolkit:'instagram',tool:'INSTAGRAM_CREATE_MEDIA_CONTAINER'}),null);
  assert.equal(publicationReceipt({...base,toolkit:'tiktok',tool:'TIKTOK_PUBLISH_VIDEO'}).status,'submitted');
});

test('reports display observations from provider reads with zero, dimensions, period and currency intact',()=>{
  const action={toolkit:'metaads',tool:'METAADS_GET_INSIGHTS',status:'done',result:{result_type:'completed',data:{data:[{campaign_name:'A',clicks:'0',impressions:120,spend:'1.40',account_currency:'USD',date_start:'2027-05-02'},{campaign_name:'B',clicks:'N/A',spend:null}]}}};
  assert.deepEqual(metricObservations(action),[
    {name:'clicks',value:0,context:'A · 2027-05-02 · USD'},
    {name:'impressions',value:120,context:'A · 2027-05-02 · USD'},
    {name:'spend',value:1.4,context:'A · 2027-05-02 · USD'}
  ]);
  assert.deepEqual(metricObservations({...action,status:'failed'}),[]);
  assert.deepEqual(metricObservations({...action,tool:'METAADS_UPDATE_CAMPAIGN'}),[]);
  const ga={toolkit:'google_analytics',tool:'GOOGLE_ANALYTICS_RUN_REPORT',status:'done',result:{result_type:'completed',data:{metricHeaders:[{name:'activeUsers'}],rows:[{dimensionValues:[{value:'Houston'}],metricValues:[{value:'12'}]}]}}};
  assert.deepEqual(metricObservations(ga),[{name:'activeUsers',value:12,context:'Houston'}]);
});

test('the approval handler blocks obsolete post revisions and immediate writes for future plans before provider calls',async()=>{
  const post={id:'post-'+randomUUID(),channel:'facebook',updatedAt:'2027-02-01T12:00:00Z',scheduledAt:new Date(Date.now()+86400000).toISOString()};
  const key='fixture-signing-key', actionId=randomUUID();
  const proposal={postRevision:post.updatedAt,toolSlug:'FACEBOOK_CREATE_POST',toolkit:'facebook',arguments:{published:true}};
  const row={id:actionId,workspace_id:'workspace-A',user_id:'user-A',employee_id:'staff-8',run_id:post.id,status:'proposed',proposal};
  const options={authorize:async()=>({id:'user-A',workspace:{plannedPosts:[post]}}),store:{get:async()=>row},apiKey:key,composio:{request:()=>assert.fail('no provider call before a valid approval')}};
  const run=async()=>{
    row.signature=signAction(row,key);
    const response=await handleActions(new Request('https://studio.codlyio.com/api/actions',{method:'POST',body:JSON.stringify({workspaceId:'workspace-A',operation:'execute',actionId})}),options);
    assert.equal(response.status,409);
    return (await response.json()).error;
  };
  assert.match(await run(),/immediate write/);
  proposal.postRevision='previous';
  assert.match(await run(),/post changed/i);
  row.run_id='report:metaads:'+randomUUID();
  assert.match(await run(),/read-only reporting tool/);
});
