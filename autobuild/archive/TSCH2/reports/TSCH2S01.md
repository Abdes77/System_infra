STATUS: DONE

Second attempt. The first attempt's work is kept as it was. New in this attempt: the names this step adds in the exact list of
`packages/db/test/schedule-tables.test.ts`, one `docs/DECISIONS.md` line about it, and `autobuild/FINDINGS.md` brought up to date.

## Done when

1. **Full `pnpm verify`: met.** One run to its end, in the background, nothing beside it, after the last code and test change
   (`.tmp/tsch2-verify.log`: `TSCH2-EXIT 0 in 1700 s`):

Verify: exit 0 in 1700 s

   Test files: 1,498 passed, 26 skipped (1,524). Tests: 57,592 passed, 48 skipped (57,640). This step skips no test.
   After it only one line on the run's time was added to `autobuild/FINDINGS.md`, and this report was written;
   `node tools/verify.mjs --only check` after that line: `verify: ok in 91.1 s`.
2. **Migrations: met.** `pnpm db:migrate` and `pnpm db:migrate --target test`, each twice: `migrate: ok, 0 file(s) applied`
   every time (the first attempt had applied the files to both). `pnpm check:migrations`: `migrations ok: 150 migration files`.
   Exactly four tenant files `3730` to `3733`, no platform `373*` file, no `create extension`.
3. **Table tests: met.** `pnpm test` with the four named files: 4 files passed, 55 tests passed (55).
   `pnpm test:contract packages/db/test/contract/client-role.test.ts`: 26 passed (26).
4. **K1 and K4:** not run; the brief leaves them to the gate.
5. **Test time: met** (budget 15 s), `schedule-calendars.test.ts`, 12 tests, from `.tmp/TSCH2S01.json`:

New test time: 0.58 s

6. **`docs/DECISIONS.md`: met.** Both `TSCH2S01: reuse existing ...` lines are at the end, with one line on the span checks and
   one on `schedule-tables.test.ts`.

## The change to `packages/db/test/schedule-tables.test.ts`

`git diff HEAD` of the file shows added names only: four entries in the index list (`schedule_calendars_pkey`,
`schedule_offers_pkey`, `schedule_offers_expires_idx`, `schedule_holds_caller_idx`), two in the list of unique indexes
(`schedule_calendars_pkey`, `schedule_offers_pkey`), and `schedule_calendars` and `schedule_offers` in the table list. The one
replaced line is that table list: `[...TABLES].sort()` became `[...TABLES, 'schedule_calendars', 'schedule_offers'].sort()`.
No existing expectation is removed or loosened.

## Deviations:

- **Two checks more than the brief lists** on `schedule_calendars`: `schedule_calendars_busy_cache_objects` and
  `schedule_calendars_busy_cache_spans` (jsonpath) refuse any element of `busy_cache` that is not exactly a `start` and an `end`
  in ISO UTC. With type and size alone an event's title would fit, against "spans only" and Q37.55. For TSCH2S04: write times
  with `Z` (as `toISOString()` does), never an offset, and no other key.
- **`packages/db/test/tenant-tables.test.ts` changed, outside "Owns".** It counts the `keep` tables exactly; the two new
  entries raise the counts from 38 to 40 and from 36 to 38.
- **`3730` was changed after it was first applied to the local `erp_dev` and `erp_test`** (first attempt, before any commit): a
  list inside the list passed the span check. The new, empty table and its row of `meta.schema_migrations` were dropped in
  these two databases and the final file applied. A database that got the first form in between would report a changed
  checksum; I know of none.
- The patterns use `[0-9]` where the brief writes `\d`: the same form.
- Nothing was searched for on npm (rule 14): the step is platform-specific tables only.

## Findings

`autobuild/FINDINGS.md`: `TSCH2-01-1` (the exact list, closed), `TSCH2-01-2` and `TSCH2-01-3` (the full verify took 1,586 s and
1,700 s, over the gate's limit of 1,000 s).

Skipped: none (the step has no live check).
