# TS10BS28a · two alerts for staff: a move in trouble, and a type that waits at the table cap

**When:** after the fifth merge of `main` (`1853c52e2b`, `autobuild/reports/TS10B.merge5.md`): TS10A and TS10S are in this
branch. If `autobuild/archive/TS10A` or `autobuild/archive/TS10S` is missing, change nothing and report `STATUS: BLOCKED`.
Migrations 3300, 3301 and 3310 never change.

## Outcome

Staff hear of a move in trouble, in whatever state it stands still, and of a type that waits at the table cap, through
the alerts they already get.

## Gate note (`docs/DECISIONS.md`, "TS10B plan, 29 December 2026")

The gate runs this step's own checks, `node tools/verify.mjs --only typecheck`, `lint` and `check`, and the complete test
suites of every package this step changed, with the isolation suites. You make no full `pnpm verify` (5,392 s here
on 29 December); TS10BS35 does. Each step still needs one green full run on its commit (board order 1031): the session sees to
it, and GitHub's green run on the track's own draft pull request counts. Last, when all else under "Done when" passes, run

    node autobuild/steps/ts10b-suites.mjs TS10BS28a

in the background with `timeout` 7200000, then wait. It finds the folders itself and leaves a proof under `.tmp/`; the gate
takes that proof while the code is the very same, so change no code after it. A test that fails: fix the cause when it is
yours; run a file you did not touch alone, and when it passes alone, name it in the report and run the command again.
`pg_ctlcluster 16 main start` before any database command; leave no process of yours running. **A reviewer** who changed
something runs this step's tests and the three `--only` commands; the gate then runs the suites on the changed code.

## Read

- `packages/server-admin/src/fleet/alert-rules.ts` (head comment, `CREDITS_PENDING_RULE`, `FLEET_RULES`) and
  `ads-rules.ts` beside it, the form to follow: a file of its own for the rules of one subject, per tenant;
  `packages/server-admin/src/fleet/locales/en.json`, `packages/server-admin/test/fleet/{alert-rules,text}.test.ts`
- `packages/db/migrations/platform/3300_record_type_moves.sql` lines 1 to 70; `packages/db/src/generated/mirror.ts`
  (what `last_error` holds)
- the codes as the code writes them: `grep -rnE
  "table_mismatch|plan_mismatch|index_failed|ddl_failed|table_cap|value_not_castable|check_failed|window_timeout|window_waiting|vacuum_waiting|index_mismatch|table_missing|records_table_missing|placement_missing|plan_type_mismatch|tenant_mismatch|tenant_not_set|generated_plan_invalid|generated_id_invalid"
  packages/db/src/generated packages/records/src/move packages/server/src/jobs`

## Owns

- `packages/server-admin/src/fleet/type-move-rules.ts` (new), `alert-rules.ts` (two entries in `FLEET_RULES` and the
  head comment), `packages/server-admin/src/fleet/locales/en.json`;
  `packages/server-admin/test/fleet/{alert-rules,text}.test.ts`
- `docs/DECISIONS.md`: lines `- TS10BSnn: ...` at the end of the section of track TS10B

## Do not change

- Migrations; `docs/contracts/**` and frozen test files; `packages/db/src/generated/**`
- The alert rules there are (seventeen in `FLEET_RULES` since the seventh merge), `CLOSED_BY_PERSON` in
  `fleet/alerts.ts` (what staff may close by hand: neither of the two new alerts, they end by themselves), and the engine that runs them

## Interfaces

**Existing code**: `defineAlertRule` and `ADS_WRONG_ACCOUNT_RULE`. No package search.

**The alerts** (`defineAlertRule`) read `platform.record_type_moves` joined to active tenants only, every 300 seconds,
and respect `ctx.tenantIds`:

- `record_type_move_failed`, `warning`, subject kind `tenant`: rows in `failed`, **or in any state but `cancelled` and
  `reverted`** with a `last_error.code` other than `table_cap`: a table that cannot be made leaves the type `planned`,
  an index that fails or a value that does not fit leaves it `moved`, a window that finds no room for an hour leaves
  it `ready`, a table that is not vacuumed for three hours leaves it `copying`, a cleaning that stops leaves
  `check_failed` on a `moved` one. One exception: `index_failed` is there from the first failed build on, and the
  phase tries three times; while `ddl_pending` is true it still tries (after the third time the index is `failed` and
  no longer waits), so such a row does not raise. Not a list of codes: the phase has more of them than have a text
  (under "Read"), and a type whose table is never made must not be silent. A refused or withdrawn request
  (`unknown_type`, `too_small`) is mirrored as `cancelled` and a cancelled failure keeps its code, so neither raises.
  Key `record_type_move_failed:<tenant id>:<type id>`; params `tenantId` uuid, `typeId` uuid, `reason`:
  `index_failed`, `table_mismatch`, `plan_mismatch`, `ddl_failed`, `value_not_castable`, `window_waiting`,
  `vacuum_waiting`, `check_failed`, `window_timeout`, or `other` for every code without a text of its own.
- `record_type_move_capped`, `info`, subject kind `tenant`: rows whose `last_error.code` is `table_cap`. Key and
  params the same without `reason`.
- Titles and bodies in plain words naming only declared params: what happened, that nothing was lost and the type is
  still served, what to do (repair the value and retry, or cancel; for the cap: raise `maxTablesPerDatabase` or
  cancel). No label or key of a tenant.

Tests on `test` with plain rows in `platform.record_type_moves`, written as `erp_admin` with `ddl_pending` false (but
one row of the case on retries, taken away again in its `finally`). Titles starting as written: "a failed move is
raised with its reason and resolved after a retry"; "a planned type whose table does not match and a moved one whose
index failed are raised"; "an index build that is still being retried raises nothing"; "a window that finds no room is
raised"; "a planned type with a code of the phase that has no text is raised as other"; "a cleaning that stopped is
raised on the moved type"; "a cancelled or reverted type raises nothing, whatever its last error"; "an unknown code is
other"; "a type waiting at the cap is raised and resolved when it is planned"; "a closed tenant raises nothing". The
test that lists all rules gets the two lines.

## Done when

- `pnpm test packages/server-admin/test/fleet` passes with every title above, the older cases unchanged
- `pnpm test packages/db/test/generated/no-generated-in-test.test.ts` passes afterwards
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `node
  autobuild/steps/ts10b-suites.mjs TS10BS28a` exits 0

## Out of scope

- Log alerts outside the application (`docs/HUMAN_TODO.md`, TS10BS36).
- Screens (part 59, tracks TUI20 and TUI24): no change under `apps/` or `e2e/`, no new browser test; no limit raised, no
  test or check made weaker or skipped.

## For the reviewer

List each code the phase, the engine and the jobs can write and say which rule raises it. Can an alert fire for a move
that is only slow, or stay open after it was solved? Does a label, key or value of a tenant reach an alert?

## A refused command (chain F, 31 December 2026)

When the permission control refuses a command, do not make the same change by another way, not even when it looks harmless. Leave it out and go
on with what does not need it; when the step cannot be done without it, stop with `STATUS: BLOCKED`. Name the refused command and the reason given in
the report. The session decides.
