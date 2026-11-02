import { handleRuntime } from '../lib/runtime-handler.mjs';
export const maxDuration = 60;
export default { fetch(request) { return handleRuntime(request, { operation: 'health' }); } };
