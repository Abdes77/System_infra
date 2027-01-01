# TUI26S04a · Ninety days, and staff's procedures

Depends on: TUI26S03b. The spec is `autobuild/SPEC.md`; its decisions D1 to D19 are not reopened here. Protect the paying customer first: a wrong shut is worse than a day of free access.

## Outcome

Every place that counts the days of a closed workspace takes them from `platform_api.workspace_end`: 90 for who was a customer, 30 for a trial that never paid, longer where somebody chose it, never earlier than told. Staff's procedures answer the days that S06 draws. Nothing here begins to delete a workspace that is only shut (S04b).

## Gate note

- **The gate** runs this step's checks from `autobuild/plan.json`: its own test files, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Run each yourself before you report. **Never `pnpm verify` here**: over 5,000 s.
- **The whole run** is GitHub's, on the pushed head at the end of the group S03b, S04a, S05, S06, S04c, S04b. The track session does all of it (`autobuild/archive/TUI26/handoff/WHOLE_RUNS.md`); you do not push, wait or write its line. A gate that says "no line" is the track session's to answer.
- **Tests:** `pnpm test <file> <file>`, never a vitest project by name (`--project node` alone leaves out more than half of the server tests). Nothing in the foreground over ten minutes: `kpi:*` and slow suites detached, output in `.tmp/`, and you read its end.
- **At the same time on 4 CPUs:** typecheck, lint and the tests of `packages/api-contract-admin` may run beside one database test. One at a time, because they share the local database, fixed ports or the browser: tests of `packages/db`, `packages/server`, `packages/server-admin`, every `kpi:*`, `pnpm test:e2e`, `test:a11y`. `--only check` beside none of these.
- **Rules:** git only to read; never `autobuild/ab.mjs`, no `playwright install`, no other agent; stop every server you start. No test, check or limit weakened, skipped or retried. An older test changes only where it asserts what this brief changes: one line at the end of `docs/DECISIONS.md` (`- TUI26S04a: ...`): the file, what it said, what it says. The repository is public: no secret, no real address, no recipe for an attack.
- **Report** `autobuild/reports/TUI26S04a.md`: line 1 `STATUS: DONE` or `STATUS: BLOCKED`; a line `Verify: whole run of the group owed`; a line `Deploy: ...` (`none`, or what the release does); each changed line of `packages/server/src/billing/events.ts` with its reason, or `events.ts: untouched`; last `## Closing block`, one line each: `Decisions`, `Fields and names for later steps`, `Changed older tests`, `Plan changes needed`, `For the chain session` (`none` where there is nothing). Later steps read only that block.
- **The reviewer** did not see the work, reads the spec's decisions first, tries to shut a customer who pays, and names every changed frozen file by its full path.

## Read

- autobuild/SPEC.md D3, D6, D7, D13, R5, R6 and correction 5; the closing blocks of the reports of S01a, S02c, S03 and S03a
- packages/db/migrations/platform/5990_workspace_end.sql: `workspace_end` and its comment
- packages/server-admin/src/lifecycle/operations.ts:285-380, auto.ts:85-130 and 290-320, alert-rules.ts:257-497 (the uses of `DELETE_AT_SQL`)
- packages/server-admin/src/procedures/{lifecycle,reopen,tenants,overrides}.ts; packages/server-admin/src/auth/{subscription-end,tenant-data}.ts
- packages/api-contract-admin/src/contract.ts:33-105, 355-403, 642-712, 1918-1928, 2039-2053
- packages/server-admin/test/lifecycle/{support.ts,auto.test.ts} (the injected clock of the tick); autobuild/FINDINGS.md, TAB2-F2

## Owns

- packages/server-admin/src/lifecycle/{operations,auto,delete,notice,alert-rules}.ts, only where they count days; src/procedures/{lifecycle,reopen,tenants,overrides}.ts; src/auth/{subscription-end,tenant-data}.ts; packages/server-admin/test/{lifecycle,tenants,overrides,trials}/**, test/revenue/deletion.test.ts
- packages/api-contract-admin/src/contract.ts and its tests, with the comments that say 30 days, "null unless closed", or that `payments.refunds` is for a closed tenant only (S04b opens it to an ended one); docs/DECISIONS.md, new lines at its end

## Do not change

- The key `lifecycle.auto_delete`, and that a plan never counts for it; the 7 days of notice; the holds; the order of the phases; what `tenants.delete` demands. `gone_at` of `workspace_end`. No migration but 5996.

## Interfaces

- `DEFAULT_CLOSED_KEEP_DAYS` goes; `DELETE_AT_SQL` keeps its name and becomes `delete_at` of `workspace_end`. The function raises for a workspace that has no row, where the old expression was null (`deletion_due` joins `tenants` from the left): the fragment is null there. The key and the status are asked first, in a `case` and not only in an `and`, so the hourly query does not compute every workspace.
- One more fragment beside it, "gone": `gone_at` of `workspace_end` not null. `setRetention` moves or ends a waiting deletion of whoever is gone, not only of status `closed` (procedures/lifecycle.ts:185-202); S04b takes the same fragment.
- `lifecycle.retention` answers the days that count and `deleteAt`, for a shut, ended workspace too. `setRetention` refuses fewer than the workspace's base with `too_small`: `keep_days` is already the greater of base and stored number, so under the lock it writes, reads `keep_days` back, and rolls all of it back when that is more than what was asked. The bound of 30 before it stays. A change of the audit years alone leaves `closed_keep_days` out of the statement.
- `tenants.reopen` writes the old `closed_at` to `tenant_overrides.gone_floor` (never lowering it, never a time to come). Its answer gets the optional field **`shut: true`** when the workspace is open again but still shut because its subscription ended.
- `tenants.get` (in `billing`) and `overrides.get`, names S06 draws word for word:
  - **`subscription`** `{ ended, at, cancelled, openUntil?, ownUntil?, held? }`: `ended` true only when `ended_at` has a day, `at` is that day; the one exception is `day_unknown`: **`ended: true, at: null`**. `ended` false: `at` is `ends_at`, never from `canceled_at`. `cancelled`, `openUntil`, `ownUntil`, `held` as the columns of `workspace_end`. Absent when it has none of `ended_at`, `day_unknown`, `ends_at` and `cancelled`.
  - A debt beside it: one that decides (D3, rule 2) leaves `ended_at` null, so the answer is `ended: false` with `at: ends_at`, or with `at: null, cancelled: true` when every subscription is over and an end was asked for. A debt from after the end shuts nothing: `ended: true` with its day, beside `pastDueSince`.
  - **`keep`** (optional; every closed or ended workspace, trials too) `{ days, until, pending, autoDelete }`: **`days`** is the number of days that counts; `until` the day the data is kept until, null while unknown or held; `pending` the day of a deletion that waits, else null; `autoDelete` whether the key is on for it.

## Added after the first review (31 December)

- **D19:** migration `packages/db/migrations/platform/5996_closed_paid_days.sql` replaces the body of `platform_api.workspace_end` (`create or replace`, `rows 1` said again, rights as they are, its comment block carried over and corrected). Only `delete_at` and `keep_until` of a closed workspace change. `docs/contracts/tenancy.md`, row `workspace_end`, with its `CONTRACT` line in docs/DECISIONS.md.
- **What staff read and do by hand:** no text may still tell anybody to delete a former customer after 30 days: `docs/RUNBOOK.md` ("When to delete", "Automatic deletion of closed tenants", the table of a trial stays 30), `docs/HUMAN_TODO.md` item 12.T11F-2, and the text `kept` of the tenant's closing in `packages/i18n/locales/en.json` ("30 days after the closing at the earliest"; `ar-XB.json` with it). They say where the day stands (`lifecycle.retention`, `deleteAt`) and that it is at least 90 days for a customer, 30 for a trial that never paid. Nothing promises more.
- The contract comment of `payments.refunds` says what the code answers today; S04b widens it.

## Done when

- D19, in `packages/db/test/platform/ended-closed-paid.test.ts` and once through `tenants.close` and `lifecycle.retention`: closed with 200 paid days left: `keep_until` is the day it was before the closing, `delete_at` the same, `gone_at` is `closed_at`; closed after the last paid day: from the closing; with a later date of staff; with a hold without a day; opened again and closed again; an unpaid trial: 30 days from its closing; one closed for a debt: from its closing; the runner deletes nothing before that day

- every check of the step passes
- `ended-days.test.ts`: a former customer closed today: queued on day 83, not on day 23, gone on day 90; a stored 30 counts as 90, 400 stays; a card-less trial goes after 30; a closing on day 40 after the end counts from the closing; an old waiting deletion with 30 days ends `extended`, nothing removed, announced anew; one past its line goes on
- `DELETE_AT_SQL` for an operation whose workspace is gone from the table: null, and the alert rules answer
- the floor: opened again with staff's date cleared, and closed again: never an earlier day than `lifecycle.retention` answered before
- `setRetention` for a former customer: 60 refused, 90 and 400 taken; for an unpaid trial 30 taken; only audit years: the days stay; a refused call leaves the row, the waiting deletion and the audit log as they were
- `subscription` and `keep` for: running, cancelled, ended and open (paid rest, staff's date, held), ended and shut, day unknown, a debt that decides (cancelled and not), a debt from after the end, closed trial, closed customer with a waiting deletion
- the tests of auto, line, delete, alert rules, reopen and trials that stood before pass; each changed one is named. Red by the 90 days alone, as far as known: `lifecycle/advertising.test.ts:125`, `lifecycle/refunds.test.ts:184`, `revenue/deletion.test.ts:126-133`, `lifecycle/stack.slow.test.ts:277`, and probably the closings 20 to 40 days ago in `auto`, `auto-switch`, `delete` and `line`. There the closing moves further back, or the 30 that is asserted becomes 90; nothing else changes
- `ERP_SLOW_TESTS=1 pnpm test packages/server-admin/test/lifecycle/stack.slow.test.ts` once, detached, its result in the report. Its case "drops the old month with finishArchiveRuns once C is gone" is red in the last 7 days of every month (TAB2-F2): older, name it, do not repair it
- `trials/lock-order.test.ts`: start from the version S02f left. Its older fault: when a cancelled subscription is saved before the extension of the trial, 422 is right and the case is red by the order of arrival. When you see it, let the extension finish first; loosen nothing

## Out of scope

- Deleting a shut workspace, its notice, the line and its open refunds (S04b); the pages (S06); the rest of the RUNBOOK (S08).
