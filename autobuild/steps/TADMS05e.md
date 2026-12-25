# TADMS05e · What the merge of main left: export, deletion, documents

- Mark: second free half (contract section 6, point 29). It uses TADH, which is in `main`, and nothing of TADS or TADY: no name,
  table, function, port, job or simulator of theirs is used, copied, stubbed or guessed. A step that finds it needs one:
  `STATUS: BLOCKED` with the name.
- Requirements: Q41.1202, Q41.1253. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1202 Q41.1253`.
- Beside: TADMS07c and TADMS05d

## Outcome

No export holds a note of staff, no deletion passes over money that may lie at TikTok, and an account whose tenant is deleted
counts as closed since the day the tenant was closed.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.10 6.24
  6.25 6.28 6.29 8`
- `autobuild/reports/` holds no report of it; the findings are in this brief: review of the merge 7b2c16c14, findings 1 to 5
- `packages/server-admin/src/lifecycle/{export,delete,auto,operations}.ts`;
  `packages/server-admin/test/lifecycle/{export,delete,auto}.test.ts`,
  `packages/server-admin/test/export-delete/ads-lifecycle.test.ts`
- `autobuild/FINDINGS.md`: `grep "TADM-F3[23]" autobuild/FINDINGS.md`; `docs/ARCHITECTURE.md`, "What is missing until TADS is
  here"; `docs/RUNBOOK.md`, "Alerts and fleet health"

## Owns

- `packages/server-admin/src/lifecycle/{export,delete}.ts`
- `packages/server-admin/test/lifecycle/{export,delete}.test.ts`,
  `packages/server-admin/test/export-delete/ads-lifecycle.test.ts`
- `docs/ARCHITECTURE.md` (the section of this track), `docs/RUNBOOK.md` (the three alerts of `ads-task-rules.ts`)

## Do not change

- `autobuild/` but for your report; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the
  report says so (`Also changed:`). In a lane your lines for `docs/DECISIONS.md` and `autobuild/FINDINGS.md` stand in the
  report.

## Interfaces and what is settled

- **Export** (TADM-F32): `tableShape` leaves out `ads_deposits.note` as it leaves out `files.bytes`, from one short list of
  table, column and reason; the manifest says that a column was left out. The export of a deletion is the same code.
- **Deletion and money, fail closed.** The phase `check` of the runner comes before `retain` and `purge`, on the automatic path
  too. New there: while the tenant has a row of `ads_deposits` that is not `failed` with a certain answer, or a balance other
  than 0, the deletion does not go on: one that staff asked for ends `failed` with `ads_money`; an **automatic** one answers
  `wait` for a day with the code in its progress, never a throw (five throws end an operation as `failed`). It is one query on
  our two tables and asks nothing of TADS. TADMS23b replaces it by remembering (`left_minor`, `money_left`) and then goes on;
  until then nothing writes a deposit, so nobody waits.
- **Closed since** (TADMS05c, merge finding 3): `deleteTenant` writes `coalesce(closed_at, <tenants.closed_at>, now())` to the
  slots.
- The second lock of the tenant's row in `deleteTenant` goes; `lockTenant` at the top is the one, and the comment says so.
- Documents: "What is missing until TADS is here" names only what is missing now; the runbook explains `ads_task_old`,
  `ads_deposit_unclear`, `ads_account_twice`. In the report: a line that TADM-F33 was repaired in `main` (K4R3).

## Done when

- `a note of staff is in no export`: a tenant with a note, exported by the real runner: no entry of the archive holds it, every
  other column does; the same for the file kept at a deletion
- `an automatic deletion does not pass money`: closed 40 days ago, 500.00 `unknown`, last balance 480.00: `wait`, nothing
  purged, the code in the progress; the same by staff: `ads_money`; a deposit that was refused for certain and a balance of 0:
  it goes on; run again after the money is gone: it ends
- `closed since the closing, not since the deletion`: `ads_closed_accounts().since` and the first day that is read; also for a
  slot that has its own `closed_at`
- attack cases: a balance below 0; a row of another tenant holds up nobody; the tenant is reopened while it waits
- the races of `packages/server-admin/test/export-delete/` pass with one lock
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadh`, `node
  autobuild/steps/tadm-checks.mjs apart`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs
  tests packages/server-admin/test/lifecycle/export.test.ts packages/server-admin/test/lifecycle/delete.test.ts
  packages/server-admin/test/lifecycle/auto.test.ts packages/server-admin/test/export-delete`, `pnpm test packages/server-admin`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope
  TADMS05e` exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a lane (contract section 3) you do not run `save`**:
  the orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS05e --report` when your work is joined. Only when you
  are told to work in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS05e` yourself, last, and copy
  its line `Verify: exit 0 in <s> s`

## Out of scope

- Remembering the amount, `managedIdle`, `tenants.close` (TADMS23b).

## Review

By an agent that did not see the work, on Opus at high effort. Delete a tenant with money at the worst moment, by staff and by
itself. Look for a second way in which a note leaves. A reviewer does not run the full `pnpm verify` (contract section 1).
