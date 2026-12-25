# TS10BS28a · two alerts for staff: a move in trouble, and a type that waits at the table cap

**When: after TS10A is merged into this branch** (the merge is the orchestrator's, not a step). If
`autobuild/archive/TS10A` is missing, the step was started too early: change nothing and report `STATUS: BLOCKED`.
Migrations 3300 and 3301 never change. TS10S (the staff procedures) may still be missing: nothing here needs it.

## Outcome

Staff hear of a move in trouble, in whatever state it stands still, and of a type that waits at the table cap, through
the alerts they already get.

## Gate note (CHAIN_C.md, difference 8)

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `lint` and `check`, not the full
`pnpm verify` (longer than its 1,000 s limit here); it asks for proof that you ran it. Last, when all else under "Done
when" passes, run `pnpm verify` once to its end: in the background with `timeout` 7200000, then wait (3,349 s after
the merge of 24 December). Only when it exits 0, write a line of its own in the report, exactly:

    Verify: exit 0

A failing test is not `exit 0`: fix the cause when it is yours; run one you did not touch alone, and when it passes
alone, name it in the report and run `pnpm verify` again. Change nothing after the green run. `pg_ctlcluster 16 main
start` before any database command; leave no process of yours running. **A reviewer** who changed something runs this
step's tests and the three `--only` commands instead.

## Read

- `packages/server-admin/src/fleet/alert-rules.ts` (head comment, `CREDITS_PENDING_RULE`, `FLEET_RULES`) and
  `ads-rules.ts` beside it, the form to follow: a file of its own for the rules of one subject, per tenant;
  `packages/server-admin/src/fleet/locales/en.json`, `packages/server-admin/test/fleet/{alert-rules,text}.test.ts`
- `packages/db/migrations/platform/3300_record_type_moves.sql` lines 1 to 70; `packages/db/src/generated/mirror.ts`
  (what `last_error` holds)
- the codes as the code writes them: `grep -rnE
  "table_mismatch|plan_mismatch|index_failed|ddl_failed|table_cap|value_not_castable|check_failed|window_timeout|window_waiting|index_mismatch|table_missing|records_table_missing|placement_missing|plan_type_mismatch|tenant_mismatch|tenant_not_set|generated_plan_invalid|generated_id_invalid"
  packages/db/src/generated packages/records/src/move packages/server/src/jobs`

## Owns

- `packages/server-admin/src/fleet/type-move-rules.ts` (new), `alert-rules.ts` (two entries in `FLEET_RULES` and the
  head comment), `packages/server-admin/src/fleet/locales/en.json`;
  `packages/server-admin/test/fleet/{alert-rules,text}.test.ts`
- `docs/DECISIONS.md`: lines `- TS10BSnn: ...` at the end of the section of track TS10B

## Do not change

- Migrations; `docs/contracts/**` and frozen test files; `packages/db/src/generated/**`
- The alert rules there are (seven in `FLEET_RULES`), and the engine that runs them

## Interfaces

**Existing code**: `defineAlertRule` and `ADS_WRONG_ACCOUNT_RULE`. No package search.

**The alerts** (`defineAlertRule`) read `platform.record_type_moves` joined to active tenants only, every 300 seconds,
and respect `ctx.tenantIds`:

- `record_type_move_failed`, `warning`, subject kind `tenant`: rows in `failed`, **or in any state but `cancelled` and
  `reverted`** with a `last_error.code` other than `table_cap`: a table that cannot be made leaves the type `planned`,
  an index that fails or a value that does not fit leaves it `moved`, a window that finds no room for an hour leaves
  it `ready`, a cleaning that stops leaves `check_failed` on a `moved` one. One exception: `index_failed` is there
  from the first failed build on, and the phase tries three times; while `ddl_pending` is true it still tries (after
  the third time the index is `failed` and no longer waits), so such a row does not raise. Not a list of codes: the
  phase has more of them than have a text (under "Read"), and a type whose table is never made must not be silent. A
  refused or withdrawn request (`unknown_type`, `too_small`) is mirrored as `cancelled` and a cancelled failure keeps
  its code, so neither raises. Key `record_type_move_failed:<tenant id>:<type id>`; params `tenantId` uuid, `typeId`
  uuid, `reason`: `index_failed`, `table_mismatch`, `plan_mismatch`, `ddl_failed`, `value_not_castable`,
  `window_waiting`, `check_failed`, `window_timeout`, or `other` for every code without a text of its own.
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
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0, and the report has the line `Verify:
  exit 0`

## Out of scope

- Log alerts outside the application (`docs/HUMAN_TODO.md`, TS10BS36).
- Screens (part 59, tracks TUI20 and TUI24): no change under `apps/` or `e2e/`, no new browser test; no limit raised, no
  test or check made weaker or skipped.

## For the reviewer

List each code the phase, the engine and the jobs can write and say which rule raises it. Can an alert fire for a move
that is only slow, or stay open after it was solved? Does a label, key or value of a tenant reach an alert?
