# TUI26S04c · Prepaid advertising money of a workspace that ended

Depends on: TUI26S04a. The spec is `autobuild/SPEC.md`; its decisions D1 to D18 are not reopened here. It is the customers' money: never pay twice, never keep what is theirs.

## Outcome

The unspent advertising money of a workspace that was cancelled goes back 7 days after its end, though the workspace is only shut and not closed.

## Gate note

- **The gate** runs this step's checks from `autobuild/plan.json`: its own test files, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Run each yourself before you report. **Never `pnpm verify` here**: over 5,000 s.
- **The whole run** is GitHub's, on the pushed head at the end of the group S03b, S04a, S05, S06, S04c, S04b (S04b ends it). The track session does all of it (`autobuild/archive/TUI26/handoff/WHOLE_RUNS.md`); you do not push, wait or write its line. A gate that says "no line" is the track session's to answer.
- **Tests:** `pnpm test <file> <file>`, never a vitest project by name (`--project node` alone leaves out more than half of the server tests). Nothing in the foreground over ten minutes: `kpi:*` and slow suites detached, output in `.tmp/`, and you read its end.
- **At the same time on 4 CPUs:** typecheck and lint may run beside one database test. One at a time, because they share the local database, fixed ports or the browser: tests of `packages/db`, `packages/server`, `packages/server-admin`, every `kpi:*`, `pnpm test:e2e`, `test:a11y`. `--only check` beside none of these.
- **Rules:** git only to read; never `autobuild/ab.mjs`, no `playwright install`, no other agent; stop every server you start. No test, check or limit weakened, skipped or retried. An older test changes only where it asserts what this brief changes: one line at the end of `docs/DECISIONS.md` (`- TUI26S04c: ...`): the file, what it said, what it says. The repository is public: no secret, no real address, no recipe for an attack.
- **Report** `autobuild/reports/TUI26S04c.md`: line 1 `STATUS: DONE` or `STATUS: BLOCKED`; a line `Verify: whole run of the group owed`; a line `Deploy: ...` (`none`, or what the release does); each changed line of `packages/server/src/billing/events.ts` with its reason, or `events.ts: untouched`; last `## Closing block`, one line each: `Decisions`, `Fields and names for later steps`, `Changed older tests`, `Plan changes needed`, `For the chain session` (`none` where there is nothing). Later steps read only that block.
- **The reviewer** did not see the work, reads the spec's decisions first, tries to shut a customer who pays, and names every changed frozen file by its full path.

## Read

- autobuild/SPEC.md D7, D14; packages/server/src/advertising/funds/ closing.ts, job.ts, stop.ts, deletion.ts, key-off.ts, deps.ts whole; packages/server/test/advertising/funds/ closed.test.ts, closeout.test.ts and support.ts (track TADY, merged); packages/db/migrations/platform/5990_workspace_end.sql, `workspace_end`; the closing block of S03 (`daysPass`)

## Owns

- packages/server/src/advertising/funds/closing.ts (`isClosed`, its head comment) and job.ts (`runCloseout`, its head comment), nothing else of that folder
- packages/server/test/advertising/funds/ended.test.ts (new); docs/DECISIONS.md, new lines at its end

## Do not change

- packages/server/src/billing/**, every migration, the rest of packages/server/src/advertising. A proven fault there is `STATUS: BLOCKED` with the failing case.

## Interfaces

- "Over" is: `tenant_runtime` says `closed`, asked first, as today; or, only for one that is `active`, `gone_at` of `workspace_end(tenant)` is not null. Both through `deps.platform ?? platformApi()`. Not `gone_at` alone: a workspace closed without a date has none, the function raises for one that has no row, and `closed.test.ts` counts the questions to `tenant_runtime`. Asked in `runCloseout` (job.ts:409-415) BEFORE it asks for the feature key, and in `endAfterClosing` (`isClosed`, closing.ts:16). `gone_at` is null for a workspace with an open debt, cancelled or not: that one stays as TADY built it (the owner is asked).
- `advertising.funds` (every 15 minutes) and the closing job can both come to such a workspace while it has the key: both decide under the lock, and nothing is charged.
- An answer that does not come is no "over": the run fails and is repeated.

## Done when

- every check of the step passes
- `workspace_end` goes by the time of the database, never by a clock of the test: the subscription is dated against the database's time (`clock_event_at` too, or `gone_at` is now), and the clocks of the process and the stand-in move for the 7 days
- cancelled, with unspent money: nothing charged after the end, back 7 days after collection ended, once; the same without the key in the plan; cancelled but still open, or in its 14 days: collection goes on as before; shut for a debt: as TADY built it, by its own tests, unchanged; cancelled with an older debt: the same as a debt; bought again within the 90 days: a refund under way goes on, none is paid twice, a new budget is a new agreement; the two jobs at once; a process that dies after the stop and before the refund
- closed as before, also without a date: TADY's own tests pass unchanged, `closed.test.ts` among them

## Out of scope

- The deletion (S04b). The renewal shortly before the last paid day (chain C knows of it).
