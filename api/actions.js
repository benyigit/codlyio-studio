import {handleActions} from '../lib/actions-handler.mjs';
export const maxDuration=120;
export default {fetch(request){return handleActions(request);}};
