import { handleRunWorker } from '../lib/run-worker.mjs';
import { waitUntil } from '@vercel/functions';
export const maxDuration=60;
export default {fetch:async function(request){
 const response=await handleRunWorker(request);
 if(response.ok && process.env.CODLY_QUEUE_DISPATCH!=='database'){const data=await response.clone().json().catch(()=>({}));if(data.worked&&data.status==='Running')waitUntil(scheduleWorker());}
 return response;
}};
function scheduleWorker(){
 const secret=process.env.CRON_SECRET;
 if(!secret)return Promise.resolve();
 const host=process.env.CODLY_APP_URL||'https://studio.codlyio.com';
 return fetch(new URL('/api/worker',host),{method:'POST',headers:{authorization:'Bearer '+secret}}).then(response=>{if(!response.ok)throw new Error('Background worker continuation failed.');}).catch(error=>console.error('Could not continue the background worker.',error));
}
