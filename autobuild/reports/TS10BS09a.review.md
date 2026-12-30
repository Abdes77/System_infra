No changes needed.

Independent review of TS10BS09a (docs/REQUIREMENTS.md section 12). Changed frozen file: `docs/contracts/tenancy.md`
(§2.5). Its text is the brief's, word for word; its CONTRACT line in `docs/DECISIONS.md` names this report.

## Is each hole closed?

- **Finding TS10A-F3 (placements, column rows, notes of a move): closed** for the restore functions. The rule answers
  `leave` before it looks at privileges, so replace, merge and an empty page all write nothing. `erp_admin` can still
  write notes in `record_type_move_dirty` directly, by the default privileges of the schema: no trigger narrows that
  table. The builder reported this; it is not a way through the restore functions.
- **The old tables `records` and `record_index` of a `split` workspace: closed**, by its own state row or by the default
  of the database. One limit, which is not new and gives no right `erp_admin` lacks: see note 1.

## What I checked

- **3812 against 3811, by reading the function bodies:** one declared variable and the two rules before point 3; signature,
  `stable`, search path and points 1 to 4 are the same. In the five local databases that hold it the body is the same, the
  owner is `erp_migrator` and no app role may execute it. 3811 and every `src` file are unchanged.
- **Where the rule is asked:** both big functions set `app.tenant_id` to the tenant of the call first, so the layout read is
  that tenant's. The layout expression is the one of the guard in 0255.
- **Other ways in:** of the `security definer` functions an app role may execute (listed from the catalog of `erp_test`),
  those of `tenant_fn` are `purge_tenant`, `dated_parts_status` and the three restore functions. Only the purge, which may
  delete, and the restore functions reach these tables. The triggers of schema `tenant` that let the migrator pass are on
  exactly `record_type_placements`, `record_type_columns`, `records`, `record_index` and `records_v2`.
- **A restore that brings back less:** none found.
  - `legacy`: old tables replaced as before. `copying`: the function still replaces them; the engine refuses such a run.
  - `split` with a row: `updated_at` of the row is compared too, so a revert and a second move in between are refused.
  - Without a row: the check and count phases compare the layouts, the default included. The swap itself does not
    compare the default with the snapshot's. Outside tests and `tools/perf/seed.ts` only migration 0253 changes the
    default, and it runs before 3812, so I see no real run that this gap reaches.
- **The ten changed cases:** changed only for the layout, the tenant the rule is asked for, or the turned expectation.
  In `rule.test.ts`, `NEEDED` is filtered only by the tables the list says are left alone, and what the rule leaves
  alone must now equal that list exactly.
- **The new tests** assert results and row versions (`ctid`, `xmin`), commit the forged rows and then run the real revert.

## Notes, nothing to change in this step

1. Low, existed before. A transaction of `erp_admin` in `repeatable read` that began while the workspace was `legacy`
   still writes `tenant.records` after the move to `split`. I tried it: a direct insert passes the guard of 0255, and so
   does the restore function, because both read the layout from the old snapshot. In `read committed` the insert is refused
   and the function writes nothing. The engine is not affected: it holds the tenant lock that the move needs.
2. `docs/ARCHITECTURE.md` (the paragraph of track TRST1 on `restore_swap`) does not mention the rule of 3811 and 3812.
   The step does not own that file; the brief of TS10BS36 is the one that names it.
3. The builder says openly that the failures on 3811 were shown afterwards, by putting the old rule back, and are no proof
   that the tests were written first. I did not repeat that run.

## Commands I ran

- The test command of the brief: 26 files, 1,705 tests passed, exit 0.
- `RECORDS_TEST_LAYOUT=legacy` over `packages/db/test/restore`, `swap.test.ts`, `other-tenants.test.ts` and
  `tenant-restore.test.ts`: 70 of 70 passed. Then `placements.test.ts` with the usual default: 6 of 6; the test databases
  are back on `split`.
- `pnpm db:migrate`, `--target test`, `--target moved --no-generated`: exit 0, 0 files applied. `pnpm check:migrations` and
  `pnpm check:frozen`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Not run: the full `pnpm verify`. I changed nothing; the builder's report records its run with exit 0.

No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
