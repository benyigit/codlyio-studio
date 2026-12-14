# Public release checklist

This is the standalone **web** repository, `benyigit/codlyio-studio`. The production repository and native iOS repository stay private.

## Completed locally

- [x] Preserved the web development history while removing `ios/`, private competitor research, and internal product requirements from every reachable commit in this repository.
- [x] Reintroduced only the sanitized current implementation roadmap. Its older production project identifier is absent from the new history.
- [x] Confirmed `.env.local` is ignored, `.claude/` is ignored, and neither is tracked.
- [x] Scanned the source history for recognizable API secrets and private-key headers; no high-confidence matches were found. Pattern scanning cannot prove that every credential is absent.
- [x] Checked the README office image for visible account, task, and credential text.
- [x] Updated a vulnerable transitive `cross-spawn` dependency; `npm audit --omit=dev` reports zero advisories.
- [x] Ran a fresh `npm ci`, 162 web tests, the office geometry check and the static build on the filtered repository.
- [x] Preserved accurate historical Claude co-author credits. Do not rewrite authorship to imply that AI tools or other contributors were absent.

## Before changing visibility

- [ ] Create and verify the new private GitHub repository; confirm the production repository remains private.
- [ ] Move the eight-month issues and private project board to the new repository; decide whether the board should become public when the repository does.
- [ ] Confirm the new repository's hosted CI run passes.
- [ ] Review historical text and assets for private customer data, copied material and less recognizable credentials. A local pattern scan is a useful check, not a full legal or security audit.
- [ ] Enable private vulnerability reporting, branch protection, secret scanning and Dependabot alerts where available.
- [ ] Review the application against the program's current criteria; make no claim of external adoption without evidence.
- [ ] Get the maintainer's final approval, then change the new repository's visibility. No preparation step changes visibility automatically.
