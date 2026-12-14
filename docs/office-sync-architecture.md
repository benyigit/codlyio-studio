# Office communication and sync

## Current boundaries

Supabase owns workspace membership, revision-checked snapshots and durable cloud runs. The run ledger has its own per-run ordering and idempotency. Web and iOS consume the workspace event stream and refresh authorized state over HTTPS. Device-bound model execution still runs in a client. Keep those paths compatible while migrating orchestration to server commands and leased local executors. Android, Windows and Watch have no client implementation in this stage.

## A. Workspace event feed

- The new migration adds a tenant-scoped event stream. A private counter row serializes committed changes per workspace. Snapshot and run revisions append metadata events in the transaction that changes the source row. The feed carries IDs and revisions only. Consumers read authorized state through the existing APIs.
- Read API: authenticated `POST /rest/v1/rpc/workspace_events_since` with `target_workspace_id`, `after_sequence` and `page_size` (1–200). The result is ordered by sequence. The next request uses the last event successfully applied. Sequences are strings on the wire to preserve integer precision. The existing read and write API is unchanged.
- Live wake-up: subscribe to `INSERT` on `public.workspace_events` filtered by workspace using Supabase Realtime. Treat the live payload as a hint. On first connect and reconnect, fetch pages after the checkpoint. Commit the local cursor only after successfully applying a page. A failed read or callback leaves it available for retry. Web exposes this in `workspace-store.js` through `workspace-events.js`. See E below for client behavior and cold-start limits.
- New events are recorded after migration. Bootstrap older workspaces from a full snapshot and read the stream from zero during migration. A future retention policy needs a reset-required response and snapshot rebase before deleting old events. The first stage leaves retention open.
- Next measurements: p50/p95 commit-to-applied under normal connectivity, reconnect backlog and errors. Use event timestamps, a client apply acknowledgement and clock-offset estimation for latency. Target p95 below one second on live connections. Local integration tests do not measure production Realtime.

## B–F. Proposed protocol and commands

| Stage | Module and durable state | Commands |
| --- | --- | --- |
| B | Server question router and queue, extending `lib/run-worker.mjs` and the run ledger. Each message records workspace, sender and routed recipient, type, run/task, parent message, chain, depth, status, deadline and associated usage. | Submit question, claim at a safe execution boundary, respond, expire/cancel, resume waiting work. Each mutation checks server identity, tenant, task revision and a scoped idempotency key. Models propose simple structured data, then the server validates it. |
| C | User message inbox, scoped directives and routing. Accepted directives carry source message, affected tasks, visibility, and the version they amend. | Send, list, preview suggested propagation, confirm a conflicting directive or restrict visibility. Use deterministic routing first and optional bounded classification when needed. |
| D | Versioned workspace/project decisions with source, effective version, author and supersession link. | Propose, approve, read effective decisions and supersede with an expected version. Treat stale writes and contradictions as explicit conflicts. |
| E | Web `workspace-store.js` / `app.js` and native client state adapters. Equivalent consumer contracts for iOS, Android, desktop, Watch. | Snapshot bootstrap, cursor replay, task and question views. Watch consumes a reduced projection. Leased desktop executors publish status and usage through the same server rules. |
| F | Scoped notification receipts and device registration, per-device durable outbound queue. | Register device, acknowledge notification globally, retry send with the original idempotency key. |

Proposed event envelope: workspace ID, ordered sequence, event type, entity ID, entity revision, server timestamp. Recipient-restricted messages and directives stay behind their own read policies. Do not publish message bodies on the shared workspace feed.

For B, the server checks the recipient against the chain ancestry and caps depth, questions per employee/task, text size and deadline. Routing picks an authorized available worker, then queues if needed. Pending questions reference the plan revision and can be cancelled when a plan changes. Server usage records link charges to the original task. Peer text remains untrusted model context and cannot grant tool access or approve an external action. All these controls require implementation and tests in B.

### B implementation and verification

Background text workers may return plain deliverables or a JSON object with type
`peer_question`, an employee ID, role or department in `to`, and `question`.
The server binds the sender, task and workspace from the leased run. It picks
the least loaded matching colleague within that run. A question, answer or
expiry checkpoints one transition, releases the lease and wakes the queue.
Low priority questions yield to independent ready tasks. A responding
employee may ask a bounded follow-up. No model tool is exposed by this path.

The private history is authoritative. The public run mirrors it for authorized
readers and emits the existing ordered run revision. An old client resuming
a run cannot discard or seed the history. Pending messages expire on the next
worker turn after five minutes. Child deadlines cannot exceed the parent's.
The ancestry check, depth of three, four questions per employee per run, six
per task, and 600/1600 character question/answer caps apply on the server.
A plan fingerprint invalidates pending questions on the next worker turn.
Usage is attached to the question and originating task. Unknown prices stay
null. An interrupted model call may have been billed before a checkpoint.

Run `npm test` for the deterministic worker and database checks. With LM
Studio running on loopback and Qwen3-8B loaded, run
`node scripts/check-local-peer-questions.mjs` for real inference through the
worker and the same database claim/checkpoint functions as the background queue,
reopening a disk-backed PostgreSQL test database between steps. Device execution, cross-run employee
load, user-facing message history and push delivery are outside this worker.


### C. Task-scoped user messages

The employee chat in the web client offers a destination when the employee has
unfinished model work in a background run. An ordinary private chat stays a chat.
For task notes, authenticated POST /api/runs with operation `directive` accepts
the run, task, employee, message UUID, text, and propagation preference. The
run creator or workspace manager can submit. The server derives the actor and
recipients. Retrying a UUID replays the original receipt, even after a restart.

PostgreSQL records the note and its task/employee bindings, advances the run
revision and emits a delivery event in one transaction. Routing considers
dependencies, role and task vocabulary. Shared notes enter relevant prompts as
user data, retaining all existing approval boundaries. Single-employee delivery
controls model context, not workspace members' existing access to run history.
Potential overlaps return prior notes or conflicting plan text and a confirmation
bound to the current scope. Confirming replaces the old notes only on the
overlapping tasks. Stable decisions are tagged as candidates only.

The worker checks for changed task context when saving a result. An outdated
turn is discarded and requeued. A provider may already have billed that turn.
The direct message store and active bindings survive stale run snapshots.
Routing is deterministic and limited to model-backed text and research tasks.
Stage E adds native task-message controls. Stage F adds a durable client outbox.

### D. Shared decisions and iOS delivery

Each office decision has a topic key and immutable revision. Managers save
from Settings → Office memory. A change to an existing topic requires the
current version and explicit confirmation in the UI. Potential overlap across
topics uses shared terms and shows the related decisions before saving. This
is a heuristic and cannot infer all semantic contradictions. Saving a new
topic after review preserves the related topics. The optional API source
references a shared task note marked as a decision candidate.

A leased background worker reads effective versions per turn; authenticated
interactive text and research clients attempt a fresh read. The worker uses
peer replies, notes and memory as reference data, with the existing plan and
approval gates controlling external operations. No tool is exposed by the
peer or plain text generation path.

iOS background-run task notes are saved atomically before transmission to
the app's protected Application Support directory. Foreground delivery
attempts use the same UUID following network errors or app relaunch. The
active account, Supabase project and workspace must match. A conflict blocks
later notes for that run until reviewed, while other runs can keep delivering.
If the selected task finishes before reconnect, the queue shows the server
rejection. The ordinary chat and local interactive runs use their existing
paths. Delivery while the app is suspended and offline cold-start workspace
browsing are outside this implementation.

#### Physical iPhone verification

1. Use a test Studio deployment and a separate Supabase test project. Apply the
   A–D migrations in order and deploy the matching API and worker with the
   background queue enabled. Sign in to the test web app as an owner or admin.
2. In Xcode open the iOS project and select a physical iPhone. Under Edit
   Scheme → Run → Arguments → Environment Variables set
   `CODLYIO_STUDIO_TEST_ORIGIN` to the HTTPS origin of the test Studio
   deployment. Run the Debug build and sign in to the same test workspace. The
   debug origin survives relaunch. Set the variable to an empty string and
   launch once from Xcode to clear it, or remove the test app.
3. On web, open Settings → Office memory. Save topic `release-tag` with
   decision `Use release marker ORBIT-17`. Submit a different decision for
   the same topic and cancel the prompt. Confirm version 1 remains. Repeat and
   approve the change. Confirm version 2 appears and a fresh background text
   task uses the updated marker when asked.
4. Use a background run with an unfinished text task assigned to a known
   employee. A run paused in Needs attention due to a missing model route
   is suitable because the task remains available while testing. On iPhone
   go to Employees → employee → Messages and select that task in Send to.
5. Disable Wi-Fi and cellular data. Send `Use phone marker COMET-42`. Confirm
   Pending delivery. Force quit the app, restore network, and reopen the app.
   Sign in if needed, select the same workspace, and keep the app in the
   foreground. Verify one delivered note and a recipient receipt. Restore any
   missing model route and resume the run to check the output.
6. While the task is still unfinished, send a second note targeting the same
   task. Confirm the iPhone shows the previous note and asks before replacing
   it. Cancel once, verify the first note remains, then send again and confirm.
   Use Only this employee on a separate retry to check that other assignees
   are omitted from the displayed delivery recipients.

For the native storage fixture from the iOS project directory:
`swiftc codlyioStudio/Core/TaskOutboxStore.swift tests/TaskOutboxStoreTests.swift -o /tmp/codlyio-outbox-test && /tmp/codlyio-outbox-test`.

## E. Web and Swift clients

Apply `20261213000000_client_sync.sql` after the D migrations and duplicate-receipt fix, before enabling the new clients. The approval trigger records an opaque action ID and sequence on insert and status transitions. It does not execute an action. The existing actions endpoint serves the authorized list.

Both clients subscribe to workspace event inserts, read ordered pages of 100 and request `workspace_event_state` with the workspace, previous sequence, last sequence in the page and known snapshot revision. Under the signed-in user's row policies the RPC returns newer snapshot data when needed, plus relevant run state. Multiple changes in one page can coalesce into one screen update. Task history comes from the run's peerQuestions array. Web escapes message text and Swift displays it verbatim.

Web and iOS retain the cursor in memory while connected or reconnecting. A five-second fallback checks for missed events. Cold starts and workspace changes bootstrap from snapshots and replay from zero. A persisted checkpoint needs a matching durable state cache before a cold restart can safely skip those reads. Large backlogs and mobile bandwidth remain open performance work.

### Local verification

- Run `npm test` and `npm run build` in the web project.
- From the Swift project run `swiftc codlyioStudio/Core/JSONValue.swift codlyioStudio/Core/OfficeEventPage.swift tests/OfficeEventPageTests.swift -o /tmp/codly-office-event-test && /tmp/codly-office-event-test`.
- In an isolated workspace open Tasks → Goals on both clients. Expand the Q&A disclosure under a step. Disconnect one client, update the question and reconnect. Check that the reply appears once and that cancelling a test proposal removes its approval action. Never execute a real connected action for this check.
- The local Chrome and Swift transport test used synthetic Q&A on the API-check run and a disposable approval. It did not invoke an LLM. The Swift transport ran on macOS. A physical device UI walkthrough remains separate.

No native Android, desktop executor or Watch target is included here. Push delivery remains outside this stage.
