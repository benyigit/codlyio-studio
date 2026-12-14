# Public release checklist

This is the standalone **web** repository, `benyigit/codlyio-studio`. The production repository and native iOS repository stay private.

## Completed locally

- [x] Preserved the web development history while removing `ios/`, private competitor research, and internal product requirements from every reachable commit in this repository.
- [x] Reintroduced only the sanitized current implementation roadmap. Its older production project identifier is absent from the new history.
- [x] Confirmed `.env.local` is ignored, `.claude/` is ignored, and neither is tracked.
- [x] Scanned the source history for recognizable API secrets and private-key headers; no high-confidence matches were found. Pattern scanning cannot prove that every credential is absent.
- [x] Checked the README office image for visible account, task, and credential text.
- [x] Added the user-provided iOS office preview as media only; the native source remains absent. The screenshot visibly names the user's Longhorn Print workspace, which the user explicitly chose to share.
- [x] Updated a vulnerable transitive `cross-spawn` dependency; `npm audit --omit=dev` reports zero advisories.
- [x] Ran a fresh `npm ci`, 162 web tests, the office geometry check and the static build on the filtered repository.
- [x] Preserved accurate historical Claude co-author credits. Do not rewrite authorship to imply that AI tools or other contributors were absent.
- [x] Created `benyigit/codlyio-studio` as a separate private GitHub repository. The production repository remains private.
- [x] Moved the eight-month planning board to the new repository: eight issues and milestones, with the first month `In Progress`.
- [x] Confirmed the new repository's first hosted CI run passed.
- [x] Re-scanned 497 reachable historical blobs: no high-confidence secrets, no non-project personal email addresses, no old production project identifier, and no private iOS or research paths.
- [x] Enabled GitHub vulnerability alerts and automated security fixes for the new repository.
- [x] Added notices for bundled fonts and third-party integration marks.

## Before changing visibility

- [ ] Decide whether the GitHub project board should become public when the repository does; its visibility is separate.
- [ ] Review historical text and assets for copied material and less recognizable credentials. The scans above are useful checks, not a full legal or security audit.
- [ ] After public visibility, enable private vulnerability reporting and any additional secret scanning or branch protection available to the repository.
- [ ] Review the application against the program's current criteria; make no claim of external adoption without evidence.
- [ ] Get the maintainer's final approval, then change the new repository's visibility. No preparation step changes visibility automatically.
