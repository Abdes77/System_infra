# TUI26S04b · The line of the deletion

Depends on: TUI26S04a, TUI26S06. The spec is `autobuild/SPEC.md`; its decisions D1 to D12 are not reopened here. Protect the paying customer first: a wrong shut is worse than a day of free access.

## Outcome

The lifecycle that exists deletes an ended workspace on its day without ever having closed `/billing` before it began to remove, and never one that was just paid for. Where the key `lifecycle.auto_delete` is off, which is everywhere, nothing is deleted by itself.

## Gate note

- **The gate** runs this step's checks from `autobuild/plan.json`: its own test files, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Run each yourself before you report. **Never `pnpm verify` here**: over 5,000 s.
- **The whole run** is GitHub's, on the pushed head at the end of the group S04a, S05, S06, S04b (this step ends it). The track session does all of it (`autobuild/handoff/TUI26/WHOLE_RUNS.md`); you do not push, wait or write its line. A gate that says "no line" is the track session's to answer.
- **Tests:** `pnpm test <file> <file>`, never a vitest project by name (`--project node` alone leaves out more than half of the server tests). Nothing in the foreground over ten minutes: `kpi:*` and slow suites detached, output in `.tmp/`, and you read its end.
- **At the same time on 4 CPUs:** typecheck and lint may run beside one database test. One at a time, because they share the local database, fixed ports or the browser: tests of `packages/db`, `packages/server`, `packages/server-admin`, every `kpi:*`, `pnpm test:e2e`, `test:a11y`. `--only check` beside none of these.
- **Rules:** git only to read; never `autobuild/ab.mjs`, no `playwright install`, no other agent; stop every server you start. No test, check or limit weakened, skipped or retried. An older test changes only where it asserts what this brief changes: one line at the end of `docs/DECISIONS.md` (`- TUI26S04b: ...`): the file, what it said, what it says. The repository is public: no secret, no real address, no recipe for an attack.
- **Report** `autobuild/reports/TUI26S04b.md`: line 1 `STATUS: DONE` or `STATUS: BLOCKED`; a line `Verify: whole run of the group owed`; a line `Deploy: ...` (`none`, or what the release does); each changed line of `packages/server/src/billing/events.ts` with its reason, or `events.ts: untouched`; last `## Closing block`, one line each: `Decisions`, `Fields and names for later steps`, `Changed older tests`, `Plan changes needed`, `For the chain session` (`none` where there is nothing). Later steps read only that block.
- **The reviewer** did not see the work, reads the spec's decisions first, tries to shut a customer who pays, and names every changed frozen file by its full path.

## Read

- autobuild/SPEC.md D1, D7, D8, R4, R5 and "Where a requirement cannot hold as worded"; the closing blocks of the reports of S01a, S01b and S04a
- packages/server-admin/src/lifecycle/{auto,notice,delete}.ts with their head comments; in delete.ts above all 855-1160 and 1430-1510; alert-rules.ts:245-440; packages/server-admin/src/tenant-lock.ts
- packages/server-admin/src/procedures/reopen.ts:38-130 (`endDeletions`, `sendWaitingEvents`)
- packages/server/src/billing/open-checkout.ts:1-60 (races 3 to 10) and 140-223 (`afterPayment`)
- packages/server-admin/test/lifecycle/{support,delete-support}.ts, line.test.ts

## Owns

- packages/server-admin/src/lifecycle/**; packages/server-admin/src/procedures/reopen.ts, only to share `sendWaitingEvents`; packages/server-admin/test/{lifecycle,export-delete}/**
- packages/server/src/billing/open-checkout.ts and the package's index, only to export what judges and expires a stored session, and to answer a closed workspace; packages/server/src/experiments/goals/revenue.ts, its comment
- docs/DECISIONS.md, new lines at its end

## Do not change

- The key and that a plan never counts for it; the 7 days of notice; the holds of staff and of posted documents; the order of the phases; the certificate; `tenants.delete`, which goes on asking for a closed workspace; `billing_subscription_save`. No migration: a proven fault of the SQL of S01a or S01b is `STATUS: BLOCKED` with the failing case.

## Interfaces

- D8, points 1 to 8, as written. "Gone" and its day come from the one fragment of S04a, with "or shut and ended" beside the status `closed` in auto, notice, delete and the alert rules. `gone_at` stands for `closed_at` in EVERY comparison (D8.7): `heldSql` (auto.ts:103-106), the stale withdrawal (auto.ts:186), `closed_since` (delete.ts:887), the closing that is compared, the order of the candidates, the alert rules; the report lists each `closed_at` left in lifecycle/** with its reason.
- The stored Checkout session is judged by the code of `afterPayment`, not by a copy: the old, paid one whose subscription has a row that is not `incomplete` is over, and the deletion goes on.
- The cursor remembers that this deletion closed the workspace. Mark and closing, and taking both back, are each one transaction with the lease-fenced checkpoint. `closed_at` is `gone_at` to the microsecond, so the later looks see the same closing.
- One more answer of `endWritesUnless`: `bought`, a current subscription found in the platform database after the closing. The mark and the closing are taken back and the deletion ends `not_closed`. After every closing that is undone the waiting events are sent again as `tenants.reopen` does.
- The notice has its own words for an ended workspace in `lifecycle/locales`, with the link to `/billing`.

- D14: TADY (prepaid advertising money) is in main by then. Its settling in `check` and before the line runs for a workspace that is only shut too, and a deletion it holds takes our closing back like the other holds (D8.6), with a test.

## Done when

- every check of the step passes, the slow suites of the lifecycle among them
- `ended.test.ts`, with the tick's clock: key off: nothing is made or mailed after 200 days (the only place that proves this); key on: queued and mailed 7 days before, once, with the right day; day 89 nothing goes, day 90 it goes; a debt that began after the end: it waits for what an open debt or refund makes a closed one wait for
- `ended-line.test.ts`, bought: in each phase before the line; saved between the closing and the first removal; each time ended `not_closed`, open, every row there
- the same file, the payment page: open at the line: expired first; paid with no row, or `incomplete`: waits, and then ends; the old paid one of the first purchase: goes on; Stripe silent: waits; a new page asked for after the closing is refused without an address
- a posted document, an open refund and a changed kept row found after the closing give the workspace back to `/billing`; a runner that dies between closing and removing goes on once
- staff's date given while the deletion waits: it ends `not_closed`, or `extended` where only the day moved; no `closed` mail between the line and the end
- a waiting deletion of a shut workspace cancelled by staff, and one stopped for posted documents: the next hourly run makes nothing, in each case; paid and ended anew afterwards: a new one is made
- the tests that stood before pass; each changed one is named

## Out of scope

- Switching the key on; deleting anything by a new way; staff's pages (S06).
