# TWS5S02: review

No changes needed.

## What was checked

- **Migrations.** 4540 adds two columns (constant default, nullable) and both checks `not valid`; 4543 validates them. The migrator
  runs each file in a transaction of its own with a lock time limit, so the scan is not under 4540's exclusive lock. It applies any file
  not yet recorded, so 4541 and 4542 can follow later. The Drizzle definition says the same as the SQL.
- **Store.** The audience is checked before `commitChange`; `null` and unknown values are refused; the update keeps the audience when
  none is named; `edited_by` is set, which the crawl's update respects (`edited_by is null` in `extract.ts`). Audit details are unchanged
  without an audience and hold the stored value with one, in the form the brief of TWS5S09 reads.
- **Exposure.** `itemOut` and the retrieval name their columns one by one, so no answer changed. Retrieval does not filter by audience
  yet (TWS5S05), and no procedure can set one before TWS5S08: in the step order no internal fact can leak in between.
- **Origins.** `byDisplayOrder`, the ranking and the extraction treat every origin but `website` alike; the new ones stand with
  manual and import facts.
- **Tests.** They assert stored rows, audit rows and database error codes, with nothing mocked and no existing case loosened.
- **Scope and licences.** No frozen contract file changed, no file copied, no new feature key, no screen.

## Commands run in this review

- `pnpm db:migrate`: 0 files applied (already applied). `pnpm check:migrations`: 148 files ok. `pnpm check:contract`: ok, 660 procedures compared.
- The step's test command: 9 files, 269 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.
- The full `pnpm verify` was not run again, since no code changed. The builder's log ends with `exit 0 in 1861 s` (62,389 passed, 48 skipped).

## Note, not a fault of this step

The "Tables" paragraph of `docs/ARCHITECTURE.md` (knowledge base) still names the three old origins; the brief of TWS5S16 adds the
track's section there and can name the new ones.
