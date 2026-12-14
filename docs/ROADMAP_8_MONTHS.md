# Eight-month public roadmap

**Planning window:** December 2026–July 2027. These are proposed targets for an open development project, not claims that the work is finished. Work is accepted only when its checks pass. The most urgent security and reliability work can move ahead of calendar order.

The [GitHub project board](https://github.com/users/benyigit/projects/2) tracks the eight monthly [issues and milestones](https://github.com/benyigit/codlyio-studio/issues?q=is%3Aissue+label%3Aroadmap). The board remains private until the maintainer decides to publish it.

| Month | Focus | Deliverables | Done when |
| --- | --- | --- | --- |
| 1 · Dec 2026 | Public foundation | English documentation, reproducible local setup, contribution and security policy, sanitized demo media, issue labels | A new contributor can run the web app and tests without production credentials; the repository passes a public-data review |
| 2 · Jan 2027 | Model setup | One route assigned to selected workers, reliable discovery and connection errors for Ollama, LM Studio and supported cloud APIs | Each supported route has a deterministic contract test and a documented live test; no unsupported provider is shown as ready |
| 3 · Feb 2027 | Manager and worker quality | Strong-model validation of question routing, timeout recovery, note-based continuation and output-quality checks | No repeated unanswered question; missing information is explicit; full-team handoff and a cloud provider are observed end to end |
| 4 · Mar 2027 | Offline and synchronization | Account-scoped note outbox, safe retry and conflict visibility across web and the separate iOS client | Offline notes stay visible and cancellable; server acknowledgment precedes delivery status; two tabs and two devices do not duplicate a note |
| 5 · Apr 2027 | Integrations and approvals | Provider capability matrix, pilot OAuth connections, approval receipts and idempotent actions | An approved pilot action has a provider receipt; simultaneous approval applies once; unsupported scopes are explained |
| 6 · May 2027 | Workspace and office customization | Prototype office expansion, room placement, user-defined departments, furniture and equipment placement on a versioned workspace layout | A workspace owner can add a department and room, place objects, save and reopen the layout on another device; entrances and walkable paths remain valid, and unauthorized members cannot edit it |
| 7 · Jun 2027 | Accessibility and operations | Keyboard/screen-reader review, monitoring, data export/retention and migration rehearsal | Critical flows are accessible, errors are observable, and a fresh test installation can be restored from documented steps |
| 8 · Jul 2027 | Public pilot | End-to-end pilot with independent users, updated docs, release gates and contribution review | Pilot findings are recorded, blockers are resolved or disclosed, and the release notes distinguish tested from planned capabilities |

## Cross-cutting rules

- Never mark a feature complete from a UI mock or unit test alone when a live provider flow is required.
- Keep production credentials and customer data out of tests and public media.
- Require explicit approval for external writes, publication, purchases and billing changes.
- Track model cost as unknown when the provider price cannot be verified.

For implementation history and current release blockers, see [IMPLEMENTATION_ROADMAP.md](../IMPLEMENTATION_ROADMAP.md).

## Future office evolution after the pilot

- **Office expansion:** Grow the floor plan without disrupting existing rooms, employee positions or saved workspaces. Expansion must support rollback and work across web and native clients.
- **Departments and rooms:** Let an authorized workspace owner add and name departments, assign workers, choose a restrained visual identity, and place purpose-specific rooms and equipment. Permissions and workspace isolation remain server-enforced.
- **Levels and progression:** Design an optional, explainable level system for workspace or employee progress. Research whether levels should unlock visual customization or reflect completed, verified work; do not equate model output volume with quality. Levels must never bypass approvals, permissions, budgets or provider limits.

These are planned capabilities, not implemented features. The [future progression issue](https://github.com/benyigit/codlyio-studio/issues/9) tracks the design decision and acceptance tests separately from the May layout prototype.
