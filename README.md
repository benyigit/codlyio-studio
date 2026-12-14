# Codlyio Studio

**A visual, self-hostable workspace for coordinating AI workers across cloud and local models.**

Codlyio Studio gives a manager a goal, turns the goal into a reviewable plan, assigns steps to configured workers, and records questions, approvals, progress, and outputs in a shared workspace. Its interactive 3D office shows where the team is working. The office is a visualization of real task state, rather than a substitute for the task record.

![Isometric Codlyio Studio office](assets/marketing/studio-office.webp)

### Native iOS preview

<img src="assets/marketing/ios-office-preview.png" alt="Codlyio Studio office on iPhone with an employee detail card" width="320">

The iOS app is a separately developed private client; its source code is not part of this repository.

> **Project status:** Active development. The repository contains a working web application and tests, but it is not a fully autonomous or production-certified agent platform. The [known limits](#known-limits) and [eight-month roadmap](docs/ROADMAP_8_MONTHS.md) are part of the project plan. The native iOS client is developed separately and its source code is not included here.

## Why this exists

Many people want to use different AI models for different jobs without losing the context of a larger project. Codlyio Studio explores a practical answer: a persistent workspace where a person can choose each worker's model, inspect the manager's proposed assignments, observe handoffs, and approve consequential external actions.

The project is independently implemented. No third-party product source code or assets are included.

## What works today

| Area | Current capability |
| --- | --- |
| Models | Per-worker routes for supported cloud providers and local Ollama or LM Studio servers. Route setup, model discovery where available, and a connection test. Cloud API keys are stored in a server-side encrypted route store. |
| Planning and execution | Manager-generated plans, assigned steps, persisted runs and events, background queue for supported cloud-model text work, and a visible task history. |
| Worker coordination | Recorded worker questions and answers, a bounded waiting period, and a visible `Needs attention` state when required information is missing. |
| Workspaces | Supabase Auth, workspace membership and roles, invitations, revision-aware snapshots, and account-scoped data access. |
| Integrations | Composio-assisted OAuth connections and reviewable external-action proposals. Availability and permissions depend on each provider and app configuration. |
| Office | Interactive Three.js scene with departments, employee state, meeting and coffee-break actions. |
| Operations | Research from bounded public URLs, technical HTML audits, content drafts, campaigns, schedules, usage and budget controls. Each has documented limits. |

## Quick start

Requirements: Node.js 22 or newer and a modern browser with WebGL.

```bash
npm install
npm start
```

Open `http://127.0.0.1:4321` for the landing page or `http://127.0.0.1:4321/office` for Studio. Without Supabase configuration, Studio uses local browser storage. For account sync and server-backed features, configure a **new Supabase project** and apply the SQL migrations in `supabase/migrations/` in timestamp order. Copy `.env.example` to `.env.local` and supply your own project settings. Never put a service-role key or a provider secret in a browser-facing variable.

To run a task, connect a model to the Manager and any workers you want to use. For a keyless trial, start a local Ollama or LM Studio server, select its model in an employee's configuration, and use the built-in connection test. An open browser session is required for device-local models.

```bash
npm test
npm run check:office
npm run build
```

The [developer guide](docs/DEVELOPER_GUIDE_TR.md) contains the fuller setup procedure, including optional integrations and deployment. Some hosted features need provider accounts and server secrets that are deliberately not supplied in this repository.

## Architecture

```text
Web app (Three.js + application UI)
  ├── Supabase Auth / PostgreSQL / Realtime (accounts, workspaces, runs, events)
  ├── Node.js API and worker (authenticated plans, model calls, bounded jobs)
  ├── Cloud model providers (user-configured routes)
  ├── Local Ollama / LM Studio (from the user's open device session)
  └── Composio (optional OAuth connections and approved tool calls)
```

The manager proposes work; the user can inspect it before execution. External writes such as posting or changing an ad account require an explicit approval record. Provider responses are treated as data, and workspace access is checked server-side. See [office synchronization design](docs/office-sync-architecture.md) and [security policy](SECURITY.md).

## Known limits

- A small local model has not consistently produced a meaningful result after a timed-out worker question is answered with a new user note. The server prevents the same question from looping and exposes the missing information.
- A model can still return a low-quality result that is marked `Done`; output quality needs stronger validation.
- Full-team question routing and a real cloud-provider run need further end-to-end verification before a broad release.
- Integrations are not universally ready: each provider's OAuth app, permission review, supported tools, and connected customer account determine what can execute.
- Device-local model work and connected-app approvals currently need an active client session. Background delivery for all native clients remains planned.
- The separate native iOS app is under development and is not open-sourced in this repository.

## Contributing

We welcome focused issues and pull requests, especially reproducible model-route tests, accessibility improvements, localization, provider adapters, and documentation. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a PR. The [roadmap](docs/ROADMAP_8_MONTHS.md) and its [GitHub issues](https://github.com/benyigit/codlyio-studio/issues?q=is%3Aissue+label%3Aroadmap) give suggested areas to work on; their dates are targets, not a promise that a feature is complete.

For a vulnerability, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## License

[MIT](LICENSE) © 2026 Yiğit Özcan. Third-party marks and fonts have [separate notices](THIRD_PARTY_NOTICES.md).
