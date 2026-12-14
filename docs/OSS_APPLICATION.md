# Claude for Open Source application notes

This is a truthful draft for the maintainer to adapt after the repository is public. **It does not assert eligibility or approval.** The Claude for Open Source program currently lists substantial ecosystem usage, external contribution, or maintainer activity as its main examples. Check the [official page](https://claude.com/contact-sales/claude-for-oss) again before submitting.

## Project summary

Codlyio Studio is an MIT-licensed web application for coordinating multiple AI workers in a persistent workspace. A manager proposes a reviewable plan, assigns tasks to workers configured with cloud or local models, and records progress, questions, approvals, and outputs. A Three.js office visualizes the team state. The repository includes a Node.js API, Supabase migrations, tests, and documentation.

## Why it is open source

The project aims to make model routing, agent coordination, approval boundaries, and synchronized workspaces inspectable and extensible. Contributors can test the orchestration logic, build provider adapters, improve accessibility, and run a local copy with their own infrastructure. The native iOS app is separate and remains private.

## Maintainer and evidence

- Maintainer: Yiğit Özcan (`benyigit`).
- Repository: `https://github.com/benyigit/codlyiostudio` (make public only after the release checklist passes).
- Live product: `https://studio.codlyio.com/`. A live product alone is not evidence of open-source adoption.
- Evidence to attach only when measured: independent contributors, merged external PRs, dependents/downloads, public user reports, reproducible demos, and release tags.
- Current disclosure: the repository is newly opening to external contributors. Do not claim established ecosystem adoption or external maintainer activity without evidence.

## Suggested answer to “Why should this project receive support?”

> I maintain Codlyio Studio, an open-source web workspace for assigning AI tasks to different cloud and local models. Its manager turns goals into reviewable plans; workers exchange recorded questions and answers, and consequential connected-app actions require user approval. The repository includes the application, database migrations, automated tests, and an eight-month roadmap. I am opening the web code to outside contributors so model routing, reliability, accessibility, and provider integrations can be improved in public. I would use Claude to review architecture, write and validate tests, improve developer documentation, and work through the published reliability gaps. The project is early: I cannot yet claim significant external adoption, and I am applying under the program's invitation to explain projects outside its listed thresholds.

## Before submitting

1. Complete [PUBLIC_RELEASE_CHECKLIST.md](PUBLIC_RELEASE_CHECKLIST.md).
2. Add a short public demo with test data and a screenshot free of account information.
3. Add the actual public repository URL and any verifiable contribution metrics to the form.
4. Verify which Claude subscription benefit is offered and whether API credits are included. Do not plan product runtime costs around a personal subscription benefit.
