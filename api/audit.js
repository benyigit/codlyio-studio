import { handleAudit } from '../lib/audit-handler.mjs';
export const maxDuration = 20;
export default { fetch(request) { return handleAudit(request); } };
