# Contributing to Codlyio Studio

Thanks for considering a contribution. This project is in active development. Small, testable changes are easiest to review.

## Before you start

1. Search existing issues and the [roadmap](docs/ROADMAP_8_MONTHS.md).
2. For a larger change, open an issue describing the user problem and the proposed approach before writing code.
3. For a security issue, use [SECURITY.md](SECURITY.md). Do not post credentials, private workspace data, or exploit details in a public issue.

## Local development

Use Node.js 22 or newer. Run `npm install`, then `npm start`. The web app is available at `http://127.0.0.1:4321`. `npm test`, `npm run check:office`, and `npm run build` are the core checks. A new Supabase project is needed for account and database integration testing; never point an automated test at another person's production project.

Put local settings in `.env.local`, which is ignored by Git. Start from `.env.example`. Do not commit API keys, tokens, customer data, copied third-party assets, or recordings of private accounts.

## Pull requests

- This repository is public, including every branch and its Git history. Submit only code and assets intended for public release. The native iOS client, private product work, customer-specific configuration, research, and credentials belong in separate private repositories; do not open a public PR containing them, even temporarily.
- Explain what changed, why, and how you tested it.
- Add a focused test when changing state transitions, permissions, worker coordination, or a security boundary.
- Keep migrations ordered by timestamp and describe how to validate them on a fresh test database.
- Mark anything you did not test. Do not claim that a mocked provider test proves a live OAuth or publishing flow.
- Keep the native iOS client out of this repository; it is maintained separately.

Please be respectful and specific in issues and code review. Maintainers may ask to narrow a large PR so it can be reviewed safely.
