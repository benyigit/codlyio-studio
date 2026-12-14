# Codlyio Studio implementation roadmap

This plan follows the current repository state. The 3D office scene is out of scope and must not be changed as part of these platform milestones.

## Product validation order

1. Model setup: verify discovery and chat with keyless local servers, one model assigned to selected staff, and clear feedback for each failed assignment. Verify paid providers separately with authorized test credentials.
2. Manager: validate brief interpretation, assignments only to available staff, dependency order, progress, and final output.
3. Sign-in and registration: verify Google, GitHub, and Apple provider configuration and actual callback flows on web and iOS, including first sign-in, returning users, cancellation, and account identity.
4. Animated introductory walkthrough after sign-up, with skip and reduced-motion support.
5. Office editor: prototype a versioned layout per workspace. Expand the floor plan, add rooms and user-defined departments, assign workers, place furnishings and equipment, verify clear entrances and walkable paths, and test editor permissions and workspace isolation before enabling shared edits.

After the public pilot, research an optional office or employee level system. Progress must be explainable and based on verified work; it must not unlock permissions, spending, provider access or external actions. See [the public roadmap](docs/ROADMAP_8_MONTHS.md) for the prototype and future backlog.

## E durumu: açık maddelerle tamam

E'nin yerel web ve fiziksel iPhone doğrulamaları yapıldı. Aşağıdaki maddeler açık kaldı ve canlıya çıkmadan önce güçlü bir modelle doğrulanacak:

1. Kullanıcı notuyla devam, yerel küçük modelde anlamlı görev sonucu üretmedi.
2. Model anlamsız bir çıktıyla görevi `Done` durumuna geçirebiliyor; sonuç kalitesi ayrıca doğrulanmalı.
3. Tam kadroda çalışanlar arası soru yönlendirme döngüsü doğrulanmadı.
4. Gerçek bulut model sağlayıcısı üzerinden yürütme yolu denenmedi.

F aşaması bu maddelerin doğrulaması yerine geçmez. E'nin açık sonuçları canlı yayın öncesi engel olarak izlenir.

## Workspace access and recovery

Workspace membership, owner/admin/member roles, email-bound invitations and revision-checked snapshots are implemented. Integrations are scoped to the signed-in account and workspace. Release checks should cover two independent customers, workspace switching during requests and recovery after concurrent edits.

## Background work and recurring workflows

Cloud-model plans run one step per worker invocation. Supabase stores the run, lease and events. In database dispatch mode a one-use ticket wakes the production worker, and a minute-based recovery job checks pending work. Completed task results survive stale resume attempts. Device model work, connected-app approvals and Chromium inspections use an open Studio session.

An owner or admin can enable or pause daily or weekly routines after connecting the Manager to a cloud model. The database computes occurrences using the selected time zone, dispatches each occurrence once and records the last run. Emergency stop disables enabled schedules. These routines send one assigned step to the Manager. Multi-step recurring plans and arbitrary unattended external actions are outside the implemented flow.

**Release checks** include queued work with a closed browser, a duplicate wake, a stale resume, cancellation, a time-zone transition and viewing the last routine run. Production setup is documented in README.

## Research, QA and software delivery

The Manager assigns tasks to employees with ready models and can perform all steps itself. Tasks distinguish writing, source research, HTML audits, rendered page checks, interactive tests and connected operations. Outputs reference the parent project and carry evidence: source URL and retrieval time, observed browser metrics, a user test record or a provider receipt.

Research reads up to three public HTTPS pages. If no URLs are supplied, optional Brave Search discovers candidate sources when its server key is configured and the workspace has no monetary ceiling. The user can supply URLs and resume if discovery is unavailable. The hosted HTML audit reports reproducible document checks. Local Chrome additionally renders the initial page with bounded first-party scripts and styles. Login, checkout and other interactive journeys require an observed test result.

**Next**: add short-lived isolated repository sandboxes with retained build/test logs and artifacts. Keep external writes and deployment subject to approval.

## Content, campaigns and analytics

Studio supports editorial drafts, workspace-time-zone calendars, campaign links, reviewable publish proposals and reporting from recognized provider metrics. The supported publication channels are Facebook, Instagram, LinkedIn, Pinterest and TikTok. Provider receipts distinguish submitted, scheduled and confirmed publication. The connected account, approved permissions and available tools determine which operations can complete. Facebook native scheduling is available when the provider operation supports it. Other future dates remain editorial plans until publication is prepared and approved.

**Next**: exercise representative providers with permitted pilot accounts. Verify media upload stages, publication receipts and reporting scopes before expanding automatic publishing.

## Usage, budgets and billing

Workspace limits cover a day, a week or a model call. Supported direct OpenAI text snapshots use input counting, an atomic USD reservation, a bounded output and settlement from verified usage at configured prices. Loopback LM Studio and Ollama remain available. Unsupported paid routes, unpriced connected operations and optional web discovery pause when a monetary limit is active. Larger billing coverage requires maintaining verified rate tables. The README lists production ledger and signing-secret setup.

Stripe Checkout, Customer Portal and signed webhook handling are available to workspace owners after merchant setup. Subscription status is recorded independently of BYOK access. Product entitlement policy, account-level reconciliation with provider invoices and additional paid model routes remain follow-ups.

## Launch readiness

Validate production OAuth app scopes, regional permissions, recovery, accessibility, monitoring, data retention/export and provider receipts with a pilot workspace. Native packages, repository sandboxes and a dedicated large-asset service remain planned.

## Earlier migration notes

- Workspace tenant, member roles, email-bound invites, member/invite management and workspace-scoped approval/runtime access are implemented in code. Existing installation migration records are intentionally not part of the public setup guide. A new installation should apply all migrations in timestamp order to a fresh project and verify membership isolation with test accounts.
- `20261105204720_secure_workspace_snapshot_writes.sql` adds role-aware, revision-checked snapshot writes, prevents members from editing employee/provider settings and blocks credential-shaped keys in stored snapshots. Snapshot writes now require this server RPC; no direct-write compatibility fallback remains in the client.
- The client now hides manager-only employee configuration and workspace policy tabs from members, blocks those save handlers, and shows each account's actual workspace role. Database/RLS checks remain authoritative once the migration is applied.
- Security follow-up on 2026-11-06 fixed a PostgreSQL NULL-role bypass in `remove_workspace_member`: authenticated nonmembers can no longer remove workspace members. Migration `20261105222118_reject_nonmember_workspace_removal.sql` is applied to production and verified with an outsider-denied probe plus an owner-success control. Regression coverage reproduces the old behavior in an isolated database, then checks the fixed behavior.
- Supabase Auth now requires at least 8-character passwords and secure password changes. Leaked-password protection remains a gated follow-up because the current Supabase Free plan does not offer it; enabling it requires an authorized Pro upgrade.
- Cloud model routes use `20261105223909_encrypted_employee_model_routes.sql`. The database worker and recurrence migrations build on the earlier queue and owner-guard migrations. Apply the complete ordered migration set under `supabase/migrations/` when provisioning a new installation.
