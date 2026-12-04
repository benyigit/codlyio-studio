import { handleBackgroundRuns } from '../lib/background-runs-handler.mjs';
import { waitUntil } from '@vercel/functions';
export const maxDuration=30;
export default {fetch(request){return handleBackgroundRuns(request,{onQueued(){if(process.env.CODLY_QUEUE_DISPATCH!=='database')waitUntil(scheduleWorker());}});}};
function scheduleWorker(){
 const secret=process.env.CRON_SECRET;
 if(!secret)return Promise.resolve();
 const host=process.env.CODLY_APP_URL||'https://studio.codlyio.com';
 return fetch(new URL('/api/worker',host),{method:'POST',headers:{authorization:'Bearer '+secret}}).then(response=>{if(!response.ok)throw new Error('Background worker dispatch failed.');}).catch(error=>console.error('Could not dispatch the background worker.',error));
}
