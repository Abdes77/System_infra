# TS10B.merge9: merge of origin/main (2efc83bb8f) into the track (19d657ef74)

320 commits, mainly TINB4 (the inbox's AI and leads), the restore rule (migrations 3811 to 3815), the module catalogue and the archive's look for its files. The decisions are in `docs/DECISIONS.md`, "TS10B, ninth merge of main".

## Conflicts

| File | Decision |
|---|---|
| `autobuild/FINDINGS.md`, `docs/DECISIONS.md` | Both sides. 18 lines that stood twice in DECISIONS stand once; "The rule of the restore functions, ahead of track TS10B" stays as main has it |
| `docs/BUILD_REPORT.md` | Main's; the line of the findings written anew by `findings.mjs --report --write` |
| `docs/HOWTO.md` | Main's wording |
| `packages/db/test/restore/rule.test.ts` | Both: the trigger that writes the notes of a move (`on: 'records_v2'`), and main's case of a `guard` table with a trigger |
| `packages/records/src/index.ts` | Both: `isMoving`, `mayAllLinked` |
| `packages/server-admin/src/lifecycle/ops-store.ts` | Both: `namesIn`, `isWhole` |
| `packages/server-admin/src/restore/swap.ts` | Only the head comment: main's facts and the moved types |
| `packages/server/test/isolation/lifecycle.test.ts` | Both sides' imports |
| `tools/contract-frozen.json` | The hashes of the merged files; CONTRACT record of `tenancy.md` (`merge of:`) in DECISIONS |
| `packages/server/src/inbox/ai/reply/job.ts` | Main's rewritten job with the track's rule in it, see below |

`git diff --stat origin/main -- autobuild/archive` is empty.

## The reply job while a type is being moved

- Before the claim: `again`, no lease, no model call, nothing written, while the messages or the conversations move.
- A refused record, also a tool's or that of the last attempt's notice to the writer, is no failure on any attempt: the lease goes back, `again` after 60 s.
- A turn with a text asks for the move inside its change (`commit.ts`), so no handover and no notice is written for a text nobody gets.
- A tool that a move refused ends the turn before the guard is asked (`generate.ts`).
- An emergency and a cancelled meeting are told at once, and once.
- A meeting that cannot be taken back during the move is not told as one that stands; the answer goes out and the run comes back for the meeting. The sweep waits too, without queueing a reply each time.
- A run that comes back is a first attempt again: it is known as a repeated one by the age of its event.

Tests: `packages/server/test/records-moving/reply-meetings.test.ts`, 11 cases, with a real placement in `switching`. Red first: ten without the changes in `commit.ts`, `generate.ts`, `settleMeetings` and `leftOver`, the eleventh without the age.

## Repaired besides

- `inbox/leads/job.ts`: while the leads move an assessment asked the model at each return, and a last attempt was recorded as `failed`. It asks no model then and records nothing. `packages/server/test/records-moving/leads.test.ts`, red first; its second case shows that a merge of leads goes on where it stood (it needed no change).
- `packages/server/test/advertising/funds/support.ts`: `remainingMs` in the job context (type error).

Looked through and left: every new statement on record tables (`rights.ts` asks `tableOf`; the restore rule knows the tables; `versionOfCommand` reads `record_versions`, which all types share), and every new `catch` around a record write in `ingest.ts`, `leads/`, `sweep.ts` and `schedule/`: each lets `RecordTypeMovingError` through to the runner.

## Commands

Tests ran on scratch databases of this merge (309 migrations, `logs` = `legacy`), with a configuration without the global setup.

| Command | Exit | Result |
|---|---|---|
| `pnpm install --frozen-lockfile` | 0 | |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | 0 | 338 fixtures of 51 checks |
| `node tools/checks/frozen.mjs` | 0 | 54 frozen files match |
| `packages/db/test/restore` | 0 | 42 passed |
| `packages/records/test` | 0 | 4,638 passed, 4 skipped |
| `packages/server/test/isolation` | **1** | 4,980 passed, 2 skipped; `registry-worker.test.ts` could not start: it copies a template the global setup builds |
| `registry-worker.test.ts` with that template, `packages/jobs/test`, `packages/db/test/inbox-leads-tables.test.ts` | 0 | 366 passed, 3 skipped |
| `packages/server/test/inbox`, `records-moving`, `schedule`, `advertising/funds` | 0 | 3,664 passed |
| `packages/server-admin/test/restore`, `lifecycle`, `export-delete` | 0 | 870 passed |

## Not run

- The full `pnpm verify`, the browser suites, `pnpm test:moved` and `pnpm test:split`: they use the shared databases, which another step was using.
- The independent review of the changed contract and of the job is owed.

## Beside it: main 76bcacd23a (bundle 21), merged by the session in the same pause

107 commits, mostly the portal's screens and settings, the builder and billing seats. Conflicts only in `autobuild/FINDINGS.md` and
`docs/DECISIONS.md`, both sides kept. No migration, and no added line in `packages` or `apps` names a record table or catches a refused
record write. `typecheck`, `lint`, `check` and `frozen.mjs --reviewed` ran on the result; the test suites run with the steps after it and
with the full verify that is still owed.
