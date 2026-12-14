# Public release checklist

This checklist records the state of the **web repository**. The iOS repository is separate and stays private.

## Completed in the local preparation pass

- [x] Confirmed `benyigit/codlyio-studio` is still private.
- [x] Confirmed `.env.local` is ignored and has never been tracked in the current Git history.
- [x] Confirmed `.claude/launch.json` is untracked. Do not add it to a commit.
- [x] Scanned 499 historical Git blobs for high-confidence provider-secret, private-key, and secret-assignment patterns; no matches found. Pattern scanning does not prove the absence of every secret.
- [x] Prepared English README, contribution guide, security policy, application draft, and eight-month roadmap.
- [x] Kept the separate iOS source repository out of this web repository.
- [x] Found and updated a vulnerable transitive `cross-spawn` version; the local production-dependency audit now reports zero known advisories.
- [x] Added CI checks for tests, office geometry, build, and dependency audit (the hosted workflow still needs to run on GitHub).
- [x] Created a private GitHub project board with eight dated milestones and eight linked issues, all in `Todo`.
- [x] Ran `npm ci`, `npm test` (162 passed), `npm run check:office`, `npm run build`, and `npm audit --omit=dev` (zero reported advisories) after the dependency update.
- [x] Checked the office image used in the README; it contains no account, task, or credential text.
- [x] Confirmed the GitHub Actions `verify` job passed for both push and pull request on the preparation branch.
- [x] Checked commit attribution: historical commits include Claude co-author credits. Preserve accurate attribution; do not rewrite history to imply that tools or collaborators were absent.

## Required before changing visibility

- [ ] Review every tracked file and commit history for personal data, copied material, private business details, or less recognizable credentials. In particular, review `LYNGL_RESEARCH.md`, `PRODUCT_REQUIREMENTS.md`, `IMPLEMENTATION_ROADMAP.md`, database migrations, and commit messages. Removing a file from the latest commit does **not** remove it from public Git history.
- [ ] Replace production-specific identifiers and migration history in `IMPLEMENTATION_ROADMAP.md` and the Turkish developer guide with generic test-environment wording where appropriate.
- [ ] Optionally capture a task-flow demo with a test workspace. Check all labels, user names, emails, tasks, and browser chrome before posting it.
- [ ] Confirm GitHub CI again after any further change to the candidate commit.
- [ ] Enable GitHub private vulnerability reporting, branch protection, secret scanning and Dependabot alerts where available.
- [ ] Decide whether the GitHub project board should become public when the repository becomes public; its visibility is separate.
- [ ] Decide whether to publish the existing history or a clean source snapshot. If any historical secret is found, rotate it before publication and remove it from the public history.
- [ ] Review the application text against the program's current criteria; do not claim external contribution or adoption without evidence.
- [ ] Get the maintainer's final approval, then change repository visibility. No step in this document changes visibility automatically.
