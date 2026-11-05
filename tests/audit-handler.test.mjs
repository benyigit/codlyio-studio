import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeHtml, fetchPublicPage, handleAudit, validateAuditUrl } from '../lib/audit-handler.mjs';

test('audit accepts only public HTTPS hostnames on the standard port', () => {
  assert.equal(validateAuditUrl('https://example.com/path#section').toString(), 'https://example.com/path');
  for (const url of ['http://example.com', 'https://localhost', 'https://127.0.0.1', 'https://10.0.0.8', 'https://example.com:8443', 'https://user:pass@example.com']) {
    assert.throws(() => validateAuditUrl(url));
  }
});

test('audit blocks DNS answers containing private addresses and unsafe redirects', async () => {
  await assert.rejects(fetchPublicPage('https://example.com', {
    lookup: async () => [{ address: '93.184.216.34', family: 4 }, { address: '10.1.2.3', family: 4 }],
    requestPage: async () => assert.fail('must not request a private DNS target')
  }), /cannot be audited safely/i);
  await assert.rejects(fetchPublicPage('https://example.com', {
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    requestPage: async () => ({ status: 302, headers: { location: 'http://127.0.0.1/admin' }, body: '' })
  }), /public HTTPS|public website/i);
});

test('audit report ties deterministic findings to the inspected page and retrieval time', () => {
  const observedAt = '2026-11-05T10:00:00.000Z';
  const report = analyzeHtml('<html><head><title>Longhorn Print</title><meta name="description" content="Custom shirts"></head><body><h1>Print today</h1><img src="shirt.jpg"></body></html>', 'https://longhornprint.com/', 200, observedAt);
  assert.equal(report.title, 'Longhorn Print');
  assert.equal(report.observedAt, observedAt);
  assert.ok(report.findings.some(item => item.id === 'image-alt' && item.severity === 'warning'));
  assert.ok(report.findings.every(item => item.sourceUrl === report.url && item.observedAt === observedAt));
});

test('audit requires authenticated workspace access and returns a bounded report', async () => {
  const unauth = await handleAudit(new Request('https://studio.example/api/audit', { method: 'POST', body: JSON.stringify({ workspaceId: 'workspace-a', url: 'https://example.com' }) }), {
    authorize: async () => { throw Object.assign(new Error('Sign in first.'), { status: 401 }); },
    fetchPublicPage: async () => assert.fail('unauthorized requests must not fetch URLs')
  });
  assert.equal(unauth.status, 401);
  assert.deepEqual(await unauth.json(), { error: 'Sign in before running a website audit.' });

  const response = await handleAudit(new Request('https://studio.example/api/audit', { method: 'POST', body: JSON.stringify({ workspaceId: 'workspace-a', url: 'https://example.com' }) }), {
    authorize: async (_request, workspaceId) => assert.equal(workspaceId, 'workspace-a'),
    fetchPublicPage: async () => ({ url: 'https://example.com/', status: 200, html: '<html lang="en"><head><title>Example</title><meta name="description" content="Example page"><meta name="viewport" content="width=device-width"></head><body><h1>Example</h1></body></html>' }),
    now: () => new Date('2026-11-05T10:00:00.000Z')
  });
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.report.title, 'Example');
  assert.equal(payload.report.observedAt, '2026-11-05T10:00:00.000Z');
  assert.ok(payload.report.findings.length <= 8);
});
