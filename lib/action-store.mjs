import {fail} from './composio-service.mjs';
export function actionStore(db,userId,workspaceId) {
 const scope=()=>db.from('external_actions').select('*').eq('user_id',userId).eq('workspace_id',workspaceId);
 async function unwrap(query){const {data,error}=await query;if(error)fail(error.code==='23505'?'Another action is already pending. Refresh its status.':error.message?.includes('rate limit')?'Action rate limit reached. Try again in a minute.':'Action storage is unavailable. Apply the external_actions migration and check access.',error.code==='23505'?409:error.message?.includes('rate limit')?429:503);return data;}
 return {
  get:id=>unwrap(scope().eq('id',id).maybeSingle()),
  list:runId=>unwrap((runId?scope().eq('run_id',runId):scope()).order('created_at',{ascending:false}).limit(100)),
  insert:row=>unwrap(db.from('external_actions').insert({...row,user_id:userId,workspace_id:workspaceId}).select('*').single()),
  transition:(id,from,patch)=>unwrap(db.from('external_actions').update(patch).eq('id',id).eq('user_id',userId).eq('workspace_id',workspaceId).eq('status',from).select('*').maybeSingle())
 };
}
