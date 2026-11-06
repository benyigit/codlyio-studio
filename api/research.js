import { handleResearch } from '../lib/research-handler.mjs';
export const maxDuration=20;
export default {fetch(request){return handleResearch(request);}};
