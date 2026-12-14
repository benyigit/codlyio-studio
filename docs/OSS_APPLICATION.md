# Codlyio Studio — open-source application dossier

- **Maintainer:** Yiğit Özcan (`benyigit`)
- **Repository:** `https://github.com/benyigit/codlyio-studio`
- **License:** MIT
- **Project:** `https://studio.codlyio.com/`
- **Status:** Active development; the web repository is being prepared privately for public release. The native iOS client is developed separately and is not open-sourced in this repository.

This document is an English source of truth for an application. Adapt its answers to the actual form after the web repository is public. It does **not** assert eligibility, external adoption, or approval. Read the current [Claude for Open Source criteria](https://claude.com/contact-sales/claude-for-oss) before submission.

## One-sentence description

Codlyio Studio is an open-source web workspace that turns a person's goal into a reviewable plan for AI workers using different cloud or local models, with visible handoffs, approvals, and persistent task history.

## The problem

A useful multi-agent system needs more than a chat box. People need to know which worker owns a task, which model it uses, what it knows, why it is waiting, what it costs, and whether an external action has actually happened. They also need to continue work across devices without silently losing or duplicating a note. Existing model choices vary by team and cost, so the workspace should not require one provider for every worker.

Codlyio Studio explores these boundaries in a product that a developer can inspect and run. The person remains the decision maker: a manager proposes assignments, workers record progress, and consequential connected-app actions require an explicit approval.

## What is in the public web repository

- A Three.js isometric office that reflects workers, rooms and activity.
- A manager planning flow with visible assigned steps and task dependencies.
- Per-worker model routes for supported cloud providers and device-local Ollama or LM Studio, with connection checks.
- A Node.js API and worker for authenticated model calls and supported background text jobs.
- Supabase migrations for workspaces, membership, roles, event replay, run leases, task directives and office memory.
- Recorded worker questions and answers, timeout boundaries and a `Needs attention` state.
- Reviewable Composio tool proposals and approval records; actual provider capabilities depend on each OAuth app, scope and account.
- Automated tests for tenant isolation, conflict handling, retry behavior, worker coordination and other critical state transitions.
- Setup, contribution, security and roadmap documentation.

The project does **not** include production secrets, provider API keys, customer workspace data, or the separate native iOS source code.

## Architecture in brief

1. The web client authenticates a person and loads the workspace they are permitted to access.
2. The Manager uses its configured model to propose a plan. The person can review the assignments before execution.
3. A cloud-model step is saved as a durable job and claimed by the authenticated worker. Device-local model steps need the user's active device session.
4. Tasks, questions, answers, approvals and outputs are stored with workspace scope and revision or idempotency controls.
5. External write proposals are presented for approval. The system distinguishes a proposal from a provider-confirmed result.

The office is the visual surface of this workflow. The durable task and event records are the source for coordination and synchronization.

## Open-source value and contribution paths

This codebase offers concrete areas where outside contributors can improve a difficult but reusable class of software: model routing, agent handoffs, safe tool execution, tenant isolation, offline synchronization and accessible visualizations. It is MIT licensed so contributors can inspect, adapt and deploy the web system with their own infrastructure.

Good entry points include a reproducible route test for a provider, an accessibility issue with a focused fix, a localization improvement, a documentation correction, or a test that exposes an actual coordination failure. Larger contributions should start with an issue so the acceptance criteria and security boundary are clear.

## Maintainer activity and evidence

As of this preparation pass, the web history retains more than 70 development commits after removing private iOS and internal research paths. It has 162 passing web tests locally, a passing office geometry check and a successful static build. The project has an eight-month GitHub roadmap with eight issues and milestones. These facts demonstrate ongoing development; they do **not** demonstrate external open-source adoption. Recheck counts immediately before applying.

The repository is currently private with no stars, forks or independent contributors recorded at the time of preparation. Historical commits include accurate AI co-author credits. Do not remove attribution or claim that all code was written without tools. The maintainer directs the product, reviews changes and owns the release decisions.

## Limits and work that would benefit from support

- **Question recovery:** A small local model has not consistently used a later user note to produce a meaningful result after a worker question times out. The repeated-question loop is blocked, but meaningful continuation needs stronger end-to-end validation.
- **Output quality:** A model can return low-quality text that is technically marked `Done`. Quality checks need evidence-based criteria.
- **Full-team routing:** The complete multi-worker handoff loop still needs a strong-model trial.
- **Real providers:** A live cloud-provider run and representative OAuth action need testing with authorized pilot accounts.
- **Offline clients:** Account-scoped note retry and device synchronization need broader tests across connectivity changes and app restarts.
- **Public developer experience:** A fresh contributor installation, a test-data demo, and clearer provider capability documentation need review.

These are published as work items rather than described as finished features. The [roadmap](ROADMAP_8_MONTHS.md) gives acceptance checks and target months.

## How I would use Claude support

I would use the six-month subscription to review and implement the published reliability work: analyze agent loops and state transitions, write targeted tests, improve error messages, assess security boundaries, and make the setup and contribution path easier for outsiders. I would keep human review, test evidence, and provider confirmation separate from model-generated suggestions. A personal Claude subscription is not a substitute for API credits for Codlyio's runtime, so this application does not assume that the product's model costs will be covered.

## Suggested application answer

> I maintain Codlyio Studio, an MIT-licensed web workspace for assigning AI tasks to workers configured with cloud or local models. A manager turns a goal into a reviewable plan, workers exchange recorded questions and answers, and consequential connected-app actions require user approval. The repository includes the application, Supabase migrations, automated tests, a contribution guide and an eight-month roadmap. I am opening the web code to external contributors because agent reliability, model routing, accessibility and safe tool execution improve when they can be inspected and tested in public. The project is early: I cannot yet claim substantial independent adoption, and I am applying under the program's invitation to explain projects outside its listed thresholds. I would use Claude to address the documented reliability gaps and make the project easier for other developers to run and contribute to.

## Text for the current application form

The form also asks for first name, last name, the email of an existing Claude account if applicable, and a repository selected through GitHub. Use the account email that actually belongs to the applicant; do not substitute the project's contact address unless it is the account email.

### “Tell us about the project's reach and impact”

> Codlyio Studio is an MIT-licensed web application for coordinating AI workers across cloud and local models. The manager turns a user's goal into a reviewable plan, assigns steps to configured workers, and records questions, approvals, progress and outputs. A Three.js office makes task state visible, while a Node.js API, Supabase migrations and automated tests implement the underlying workspace. I maintain the project and have kept an active development history, including more than 70 web commits after removing the private iOS client from this repository. The current suite has 162 passing web tests, and an eight-month public roadmap tracks reliability, accessibility, model routing and integration work. The project is newly opening to external contributors, so I cannot honestly claim dependency counts, download volume or a large contributor community yet. Its potential value is as an inspectable, self-hostable example of multi-model orchestration with explicit human approvals and persistent task history. I welcome outside contributors and have published setup, security and contribution guidance.

### “How will you use the subscription for your project?”

> I would use Claude to review the architecture and tests for worker-to-worker handoffs, timeout recovery, note-based continuation, offline synchronization and safe connected-app actions. The next priorities are validating a full-team question-routing run with a strong model, preventing low-quality results from being marked complete, improving provider connection errors, and making the repository easier for a new contributor to run. I would use the subscription for code review, focused test design, documentation and accessibility work. I will keep test evidence, human approval and real provider receipts separate from model-generated suggestions. The subscription would support my maintainer work; I do not assume it includes API credits for the product's users.

### Optional “Other info”

> Repository: https://github.com/benyigit/codlyio-studio — roadmap: https://github.com/users/benyigit/projects/2. The native iOS client is developed separately and its source is not public. I am applying as an early maintainer under the invitation to explain projects outside the listed quantitative thresholds.

## Submit only after checking

1. Complete [the public-release checklist](PUBLIC_RELEASE_CHECKLIST.md) on the standalone web repository.
2. Make the **web repository** public; leave the iOS repository private.
3. If desired, make the GitHub project board public separately. Issues in the web repository become visible when the repository does.
4. Attach the office image from `assets/marketing/studio-office.webp` and, if the form supports it, the user-provided iOS preview from `assets/marketing/ios-office-preview.png`. The iOS source is not public. A task-flow recording should use test data only.
5. Enter verifiable metrics only: public repository URL, contribution records and any genuine usage evidence. Do not invent stars, users, downloads or external maintainers.
6. Check the program's current benefit and terms. A six-month Claude Ultra subscription is distinct from Claude API credits.
