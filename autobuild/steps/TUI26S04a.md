# TUI26S04a · Ninety days, and staff's procedures

Depends on: TUI26S03. The spec is `autobuild/SPEC.md`; its decisions D1 to D12 are not reopened here. Protect the paying customer first: a wrong shut is worse than a day of free access.

## Outcome

Every place that counts the days of a closed workspace takes them from `platform_api.workspace_end`: 90 for who was a customer, 30 for a trial that never paid, longer where somebody chose it, never earlier than told. Staff's procedures answer the days that S06 draws. Nothing here begins to delete a workspace that is only shut (S04b).

## Gate note

- **The gate** runs this step's checks from `autobuild/plan.json`: its own test files, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Run each yourself before you report. **Never `pnpm verify` here**: over 5,000 s.
- **The whole run** is GitHub's, on the pushed head at the end of the group S04a, S05, S06, S04b. The track session does all of it (`autobuild/handoff/TUI26/WHOLE_RUNS.md`); you do not push, wait or write its line. A gate that says "no line" is the track session's to answer.
- **Tests:** `pnpm test <file> <file>`, never a vitest project by name (`--project node` alone leaves out more than half of the server tests). Nothing in the foreground over ten minutes: `kpi:*` and slow suites detached, output in `.tmp/`, and you read its end.
- **At the same time on 4 CPUs:** typecheck, lint and the tests of `packages/api-contract-admin` may run beside one database test. One at a time, because they share the local database, fixed ports or the browser: tests of `packages/db`, `packages/server`, `packages/server-admin`, every `kpi:*`, `pnpm test:e2e`, `test:a11y`. `--only check` beside none of these.
- **Rules:** git only to read; never `autobuild/ab.mjs`, no `playwright install`, no other agent; stop every server you start. No test, check or limit weakened, skipped or retried. An older test changes only where it asserts what this brief changes: one line at the end of `docs/DECISIONS.md` (`- TUI26S04a: ...`): the file, what it said, what it says. The repository is public: no secret, no real address, no recipe for an attack.
- **Report** `autobuild/reports/TUI26S04a.md`: line 1 `STATUS: DONE` or `STATUS: BLOCKED`; a line `Verify: whole run of the group owed`; a line `Deploy: ...` (`none`, or what the release does); each changed line of `packages/server/src/billing/events.ts` with its reason, or `events.ts: untouched`; last `## Closing block`, one line each: `Decisions`, `Fields and names for later steps`, `Changed older tests`, `Plan changes needed`, `For the chain session` (`none` where there is nothing). Later steps read only that block.
- **The reviewer** did not see the work, reads the spec's decisions first, tries to shut a customer who pays, and names every changed frozen file by its full path.

## Read

- autobuild/SPEC.md D3, D6, D7, R5, R6 and correction 5; the closing blocks of the reports of S01a and S03
- packages/server-admin/src/lifecycle/operations.ts:285-380, auto.ts:85-130 and 290-320, alert-rules.ts:245-440 (the uses of `DELETE_AT_SQL`)
- packages/server-admin/src/procedures/{lifecycle,reopen,tenants,overrides}.ts; packages/server-admin/src/auth/{subscription-end,tenant-data}.ts
- packages/api-contract-admin/src/contract.ts:50-105, 355-403, 1880-1890, 2000-2006
- packages/server-admin/test/lifecycle/{support.ts,auto.test.ts} (the injected clock of the tick)

## Owns

- packages/server-admin/src/lifecycle/{operations,auto,delete,notice,alert-rules}.ts, only where they count days; src/procedures/{lifecycle,reopen,tenants,overrides}.ts; src/auth/{subscription-end,tenant-data}.ts; packages/server-admin/test/{lifecycle,tenants,overrides,trials}/**
- packages/api-contract-admin/src/contract.ts and its tests; docs/DECISIONS.md, new lines at its end

## Do not change

- The key `lifecycle.auto_delete`, and that a plan never counts for it; the 7 days of notice; the holds; the order of the phases; what `tenants.delete` demands. No migration.

## Interfaces

- `DEFAULT_CLOSED_KEEP_DAYS` goes; `DELETE_AT_SQL` keeps its name and becomes `delete_at` of `workspace_end`. The key and the status are asked first, so the hourly query does not compute every workspace.
- `lifecycle.retention` answers the days that count and `deleteAt`, for a shut, ended workspace too. `setRetention` refuses fewer than the workspace's base with `too_small`; changing only the audit years writes no number of days that shortens anything.
- `tenants.reopen` writes the old `closed_at` to `tenant_overrides.gone_floor` (never lowering it, never a time to come). Its answer gets the optional field **`shut: true`** when the workspace is open again but still shut because its subscription ended.
- `tenants.get` (in `billing`) and `overrides.get`, names S06 draws word for word:
  - **`subscription`** `{ ended, at, openUntil?, ownUntil?, held? }`: `at` the planned or last paid day, never from `canceled_at`; **ended with an unknown day is `ended: true, at: null`**; `openUntil`, `ownUntil`, `held` as the columns of D7.
  - **`keep`** (optional; every closed or ended workspace, trials too) `{ days, until, pending, autoDelete }`: **`days`** is the number of days that counts; `until` the day the data is kept until, null while unknown or held; `pending` the day of a deletion that waits, else null; `autoDelete` whether the key is on for it.

## Done when

- every check of the step passes
- `ended-days.test.ts`: a former customer closed today: queued on day 83, not on day 23, gone on day 90; a stored 30 counts as 90, 400 stays; a card-less trial goes after 30; a closing on day 40 after the end counts from the closing; an old waiting deletion with 30 days ends `extended`, nothing removed, announced anew; one past its line goes on
- the floor: opened again with staff's date cleared, and closed again: never an earlier day than `lifecycle.retention` answered before
- `setRetention` for a former customer: 60 refused, 90 and 400 taken; for an unpaid trial 30 taken; only audit years: the days stay
- `subscription` and `keep` for: running, cancelled, ended and open (paid rest, staff's date, held), ended and shut, day unknown, a debt beside it, closed trial, closed customer with a waiting deletion
- the tests of auto, line, delete, alert rules, reopen and trials that stood before pass; each changed one is named

## Out of scope

- Deleting a shut workspace, its notice and the line (S04b); the pages (S06); the RUNBOOK (S08).
