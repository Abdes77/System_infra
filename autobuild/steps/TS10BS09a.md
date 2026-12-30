# TS10BS09a · migration 3812, the restore functions leave placements and the old record tables of a split workspace alone

**When: after TS10A is merged into this branch** (the merge is the orchestrator's, not a step). If
`autobuild/archive/TS10A` is missing, the step was started too early: change nothing and report `STATUS: BLOCKED`.
Migrations 3300 and 3301 never change. TS10S (the staff procedures) may still be missing: nothing here needs it.

## Outcome

The restore functions, which run as `erp_migrator`, no longer let `erp_admin` write a placement, a column row or a
note of a move (finding TS10A-F3), nor the old tables `records` and `record_index` of a workspace whose records moved
to the split table. In both cases a trigger narrows the right and not a revoke, so the rule of TS10BS07a did not see
it. A restore works as before.

## Gate note (CHAIN_C.md, difference 8)

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `lint` and `check`, not the full
`pnpm verify` (longer than its 1,000 s limit here); it asks for proof that you ran it. Last, when all else under "Done
when" passes, run `pnpm verify` once to its end (in the background, then wait; 15 to 30 minutes). Only when it exits
0, write a line of its own in the report, exactly:

    Verify: exit 0

A failing test is not `exit 0`: fix the cause when it is yours; run one you did not touch alone, and when it passes
alone, name it in the report and run `pnpm verify` again. Change nothing after the green run. `pg_ctlcluster 16 main
start` before any database command; leave no process of yours running. **A reviewer** who changed something runs this
step's tests and the three `--only` commands instead.

## Read

- `packages/db/migrations/tenant/3811_restore_rule.sql` (whole) and `packages/db/test/restore/rule.test.ts`
  (TS10BS07a); `autobuild/FINDINGS.md`, TS10A-F3
- `packages/db/migrations/tenant/0250_records_storage_state.sql` and `0255_records_guard_qualified_types.sql` (the
  guard: in `split` only `erp_migrator` passes); `3301_record_type_placements.sql` (who may change what)
- `packages/server-admin/test/restore/swap.test.ts` (`beforeAll`, KR2, the block "TS10A: a placement and its column
  rows"), `other-tenants.test.ts` (`beforeAll`); `dry-run.test.ts` lines 318 to 332 (how a file pins its tenants to
  the layout `legacy`)
- `packages/db/test/restore/functions.test.ts` ("replaces every table of A");
  `packages/server/test/isolation/tenant-restore.test.ts` ("restore_swap for A whose stage holds rows that claim ...")
- `packages/db/src/records-split.ts`: `revertTenantRecords`; `docs/contracts/tenancy.md` §2.5; `docs/HOWTO.md`, "How
  to change a frozen contract"

## Owns

- `packages/db/migrations/tenant/3812_restore_rule_placements.sql` (new)
- `packages/db/test/restore/placements.test.ts` (new); the tests under "Tests that restore into a split workspace",
  only as said there
- `docs/contracts/tenancy.md` §2.5; `tools/contract-frozen.json` (written by `pnpm contract:record`) and the record
  line it prints, filled in, at the end of `docs/DECISIONS.md`
- `docs/DECISIONS.md`: lines `- TS10BSnn: ...` at the end of the section of track TS10B

## Do not change

- Every other migration, 3811 among them; `packages/*/src/**`; frozen test files; what a restore does for a workspace
  in the layout `legacy`

## Interfaces

No package search. 3812 re-creates `tenant_fn.rule_of_restore` (`create or replace`, same signature, `stable`, search
path, no grants) with the body of 3811 and two rules more, before its point 3. The two big functions stay: they know
`leave`, and they set `app.tenant_id` before they ask. (Not in 3302: a fresh database runs that before 3811, which
would put the old rule back.)

1. `record_type_placements`, `record_type_columns`, `record_type_move_dirty`: `leave`. `erp_admin` chooses the staged
   rows and holds all rights on the three; only the triggers of 3301 narrow them, and those let the migrator pass: a
   staged row makes a `moved` placement with any table name or a `live` column, an empty page deletes a `moved` one.
   **Left alone, not refused**: every restore stages the first two, also one of an older server. Not `compare`: the
   guard of the check phase found both equal, and TS10BS28 compares them by state.
2. `records` and `record_index`: `leave` when the layout of the tenant in `app.tenant_id` is `split`: its row
   `records` in `tenant.storage_state`, **and without one the default of the database** in `storage.defaults`, as the
   guard of 0255 reads it; else as today. Proved on 23 December 2026: `erp_admin` planted a record of version 99 in
   `tenant.records` of a `split` workspace. No list reads it there, but `pnpm db:storage revert` does: with a state
   row it keeps the newer version of a record both tables have; **without one, where the default is `split`, it also
   keeps every old record the new table lacks** (`adopted` in `revertTenantRecords`), so there any planted row comes
   to life. **A restore loses nothing**: it goes on only when the state row is the same live and in the snapshot, and
   the engine refuses when the layouts differ, the default included; between the two no app role could write these
   tables, while the migrator only removes old copies there or changes that row. Write this into the migration's
   comment and a DECISIONS line.

**Tests first**: write `packages/db/test/restore/placements.test.ts` before 3812, run it, and put its failures into
the report after the words `Failed first:`. As `erp_admin`, titles starting as written: "the restore functions cannot
make, change or delete a placement or a column row" (a forged `moved` row, a `live` column, an empty page over a
`moved` placement, each also through the merge argument); "the old record tables of a split workspace cannot be
written through the restore functions" (a newer version of a record both tables have, a record the new table lacks, an
empty page, `record_index` too; then `revertTenantRecords` brings nothing forged back); "the same for a workspace
without a state row, whose old records survive the revert" (`setRecordStorage(<id>, null)`, with old records the
online step has not adopted; on a run with the default `legacy` the same case expects its old tables replaced: no
skip); "a workspace in the old layout gets its old record tables back"; "a swap that names them restores every other
table"; "the purge still deletes them".

**Tests that restore into a split workspace.** Tried on 23 December 2026 with both rules on the merged tree: ten
existing cases fail, because their tenants are `split` and their records are written to `tenant.records`, or because
they list what the rule says. Change these and nothing else, each with a DECISIONS line:

- `swap.test.ts` (KR2, "ends in needs_command ...", "resumes between staging pages ...") and `other-tenants.test.ts`
  (both cases): after the tenants are made, before the first rows, the ones whose records go to `tenant.records` (`a`,
  `r`, `t`; `a`) are pinned with `setRecordStorage(<id>, 'legacy')`, as `dry-run.test.ts` does. No expectation
  changes; tried, all pass.
- `swap.test.ts`, TS10A's "restore_swap puts back a placement in created ..." asserts the first hole: turn it round to
  "restore_swap leaves a placement and its column rows as they are".
- `functions.test.ts` and `tenant-restore.test.ts` (one case each): their tenant A is pinned to `legacy` the same way,
  and the helpers ask the rule with that tenant in `app.tenant_id`.
- `rule.test.ts`: the walk of the manifest and "no table is named in the rule without need" ask with a tenant in
  `legacy`, one in `split` and one without a state row; a short list in the test names the five tables whose right a
  trigger narrows, each with the trigger, and expects "left alone" for them (the old two only in `split`). Its text
  "what to do for a new table" names that case too.

`tenancy.md` §2.5 gains: "They take only a table on which `erp_admin` holds `INSERT` and `DELETE`, or one a restore
must replace; `storage_state`, `record_type_placements`, `record_type_columns` and `record_type_move_dirty` they never
change, nor `records` and `record_index` of a tenant in the layout `split` (by its own row or by the database's
default), and a swap is refused when the staged `storage_state` differs from the live one."

## Done when

- the report has `Failed first:` with the failures on 3811; `pnpm db:migrate`, `pnpm db:migrate --target test`,
  `--target moved --no-generated` and `pnpm check:migrations` exit 0
- `pnpm test packages/db/test/restore packages/db/test/contract packages/db/test/records-revert.test.ts
  packages/server-admin/test/restore packages/server/test/isolation/tenant-restore.test.ts
  packages/server/test/isolation/record-storage.test.ts` passes, with every title above
- the record line of `docs/contracts/tenancy.md` names `autobuild/reports/TS10BS09a.review.md`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0, and the report has the line `Verify:
  exit 0`

## Out of scope

- The records of a moved type in a restore (TS10BS28).
- No screen, no new browser test, no change under `apps/` or `e2e/` (builder rule 16); no limit raised, no test or
  check made weaker or skipped.

## For the reviewer

You are the independent review of finding TS10A-F3 and of the hole in the old record tables (docs/REQUIREMENTS.md
section 12): say in the report whether each is closed. Compare 3812 with 3811 line by line. Look for another function
of `tenant_fn` an app role may execute that reaches a placement, a column row, a note or the old tables (the purge may
delete), and for a restore that worked before and now brings back less: a workspace in each of the three layouts, one
without a row in `storage_state`. Were the ten cases changed for nothing but the layout or the turned expectation?
**Frozen files.** The review report must name each changed frozen file by its full path: `docs/contracts/tenancy.md`.
