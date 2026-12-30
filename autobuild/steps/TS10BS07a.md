# TS10BS07a · the restore functions write only what a restore needs

**When: early.** Needs nothing of tracks TS10A and TS10S, which are not in `main` yet: never read, copy or name a
file, table, trigger, function or type that exists only on their branches, nor the database target `moved`. Everything
below exists on this branch today.

## Do this first

The work is written already. The builder of TS10BS07 finished it and stopped only because one protected test
contradicts that brief; the decision is taken here. Take it over and finish it; do not write it anew:

1. `git apply --check autobuild/failed/TS10BS07.patch && git apply autobuild/failed/TS10BS07.patch`. It brings 3811,
   `rule.test.ts` and the changes under "Owns". If it does not apply, build the step from this brief and say so.
   Compare the two.
2. `git apply autobuild/steps/ts10b-kr2.diff`: the only change allowed in `packages/server-admin/test/restore`, to the
   byte (the gate compares the file's hash, and every other file there with commit `ce54a0724`). In case KR2 of
   `swap.test.ts` `storage_state` alone now expects zero deleted and zero inserted, every other table as before, and
   its row must be the very one from before the swap (same `xmin`). Tried: all cases pass.
3. One change in 3811, for TS10BS09a: both functions set `app.tenant_id` **before** they ask the rule (today after
   it), so that a later rule can look at the tenant's record layout. First the test, in `rule.test.ts`: "the rule is
   asked behind the tenant of the call" (the small function replaced, in a transaction that is rolled back, by one
   that says `replace` only when `app.tenant_id` is the tenant of the call): it fails with `invalid_table` on the
   patch's 3811.
4. `docs/DECISIONS.md` has the lines `- TS10BS07: ...` already. Leave them, but take out the last sentence of the
   first ("The case KR2 ... still expects the old counts ..."), and add after them, as one line:

    - TS10BS07a: the case KR2 of `packages/server-admin/test/restore/swap.test.ts` now expects zero deleted and zero inserted for `storage_state` alone, and that its row is untouched (same `xmin`): the old expectation asserted that the restore functions rewrite the record layout of a tenant, which is what 3811 stops. Every other table is expected as before.

5. Run everything under "Done when" yourself; the older report is no proof for you.

The local databases hold the old 3811 and `db:migrate` refuses a changed file. After point 3, for each of `erp_dev`,
`erp_test`, `erp_test_tenant` and `erp_test_tenant_b`, then migrate again:

    runuser -u postgres -- psql -X -v ON_ERROR_STOP=1 -d <database> -c "do \$\$ begin if to_regclass('meta.schema_migrations') is not null then delete from meta.schema_migrations where kind = 'tenant' and name = '3811_restore_rule.sql'; drop function if exists tenant_fn.rule_of_restore(text); end if; end \$\$"

## Outcome

`erp_admin` can no longer use the restore functions to write a table it may not write itself. Before,
`restore_stage_put` and `restore_swap` ran as `erp_migrator` and took every table but seven names, `storage_state`
among them. A rule closes this, and a restore works as before, also from a server of the version before.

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

- `autobuild/reports/TS10BS07.md`; `packages/db/migrations/tenant/3810_restore_stage.sql` beside the patch's 3811;
  `packages/db/src/tenant-tables.ts` (the kinds)
- `packages/server-admin/src/restore/stage.ts` lines 25 to 60 (what is staged); `swap.ts` lines 300 to 350;
  `errors.ts` (`failureCode`)
- `packages/db/test/restore/functions.test.ts` (the case "replaces every table of A ...");
  `packages/server/test/isolation/tenant-restore.test.ts` lines 180 to 215 and 600 to 745; `docs/contracts/tenancy.md`
  §1.7, §2.5

## Owns

- `packages/db/migrations/tenant/3811_restore_rule.sql`, `packages/db/test/restore/rule.test.ts` (new);
  `packages/server-admin/src/restore/errors.ts` (one code), comments in `restore/swap.ts` and
  `packages/db/src/restore.ts`
- the list of swapped tables in `packages/db/test/restore/functions.test.ts` and
  `packages/server/test/isolation/tenant-restore.test.ts`; `swap.test.ts` by the diff alone; `docs/DECISIONS.md`,
  section `## Final build, track TS10B`

## Do not change

- Every other migration; every other file of `packages/server-admin/test/restore`; `stage.ts`; what TS10A also
  changes: `packages/db/src/{contract,index,env,migrate,testing,tenant-tables}.ts`, `docs/contracts/**` (the sentence
  of `tenancy.md` §2.5 comes with TS10BS09a), `vitest.config.ts`, `package.json`

## Interfaces

No package search. 3811 (after 3810, so not a 33xx) makes one small function and re-creates the two big ones, their
signature, owner, search path and grants unchanged:

- `tenant_fn.rule_of_restore(p_table text) returns text`, `stable`, invoker, executable by nobody but its owner,
  decides for a table of schema `tenant`: the names and prefixes 3810 never rewinds `refuse`; `storage_state`
  `compare`; the ten tables a restore must replace although `erp_admin` may not insert or delete there
  (`config_versions`, `config_object_revs`, `record_versions`, `record_index`, `record_index_fields`,
  `record_index_v2`, `activity`, `file_objects`, `print_outputs`, `legal_entities`) `replace`; every other table
  `replace` when `erp_admin` holds `INSERT` **and** `DELETE`, else `refuse` (nine tables today). `refuse` is
  `invalid_table`.
- `restore_swap` leaves a table with `compare` or `leave` as it is, answered with `{ "deleted": 0, "inserted": 0 }`,
  its pages deleted at the end. For `compare` it first asks, before the first delete, that the staged rows equal the
  live ones, else `changed_since:<table>`. `leave` has no table yet: TS10BS09a gives it some.
- `storage_state` is compared and not refused: the engine stages every `guard` table, so a refusal would end every
  restore; and the layout can change between the check phase and the swap. `failureCode` passes on
  `changed_since:<table>`; an older server ends such a run as `internal`, with nothing changed.

**The tests** of `rule.test.ts`, as `erp_admin` in every tenant database of the run, titles starting as written: "the
restore functions cannot change the record layout of a tenant"; "a table erp_admin may not write is refused unless a
restore needs it"; "every table of the manifest has the treatment its kind asks for" (from `TENANT_TABLES`, the
catalog and the real privileges, not from the function; its failure message says what to do for a new table); "a table
that is left alone keeps its rows"; "equal rows of the layout let the swap go on"; "no app role may run the rule";
"the rule is asked behind the tenant of the call".

**Tests of TRST1.** `restorable` in `functions.test.ts` and `swapSets` with its two neighbours in
`tenant-restore.test.ts` leave out what is refused or left alone, read from the rule as its owner, and each refused
table joins the cases that expect `invalid_table`. No other expectation changes but KR2 (above).

## Done when

- the report has `Failed first:` with the nine failures on 3810, quoted from `autobuild/reports/TS10BS07.md` and
  marked as read there (repeated on 23 December 2026 in a scratch database without 3811: 9 of 9 failed; do not run
  them again), and the failure of the new case of point 3, run by you
- `pnpm test packages/db/test/restore packages/server-admin/test/restore
  packages/server/test/isolation/tenant-restore.test.ts packages/server/test/isolation/client-functions.test.ts
  packages/server/test/isolation/definer-temp-types.test.ts packages/server/test/isolation/record-storage.test.ts
  packages/db/test/tenant-tables.test.ts` and `pnpm test:contract packages/db` pass, every title above, KR2 and U too
- `pnpm db:migrate`, `pnpm db:migrate --target test` and `pnpm check:migrations` exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0, and the report has the line `Verify:
  exit 0`

## Out of scope

- The tables of the placements and the old record tables (TS10BS09a); the documents (TS10BS36).
- No screen, no new browser test, no change under `apps/` or `e2e/` (builder rule 16); no limit raised, no test or
  check made weaker or skipped.

## For the reviewer

You are the independent review of a permission change (docs/REQUIREMENTS.md section 12): say in the report whether the
hole is closed. Compare both big functions with 3810 line by line: only the rule, the comparison and the earlier
`app.tenant_id` may be new. Can a caller make the comparison pass and still change the row? Does any run that worked
before now end with `invalid_table`? **A hole stays open here on purpose:** `erp_admin` can still write the old tables
`records` and `record_index` of a `split` workspace through `restore_swap`, because the guard trigger of 0250 lets
`erp_migrator` pass (proved by a test on 23 December 2026; so in 3810 too; nobody reads them there). TS10BS09a closes
it. Say whether you agree; look for another table whose right only a trigger narrows (`current_user` in the
migrations).
