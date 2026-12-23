# Review of TADSS06: Schedules with `due`

No changes needed.

No code or test was changed, so the builder's full run still counts (`verified TADSS06`: ok). The only edit is the
"Fable owed" line at the end of `autobuild/FABLE_OWED.md`, as the brief asks. No frozen contract file changed. Nothing was
copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## What was checked

- **`runSchedules`, line by line.**
  - Tenant of another database, closed tenant, missing feature: `scheduledTenant` and `wouldRun` are the same checks for the walk
    and for `due`, so an id that `due` names cannot get past what the walk would refuse.
  - Without `due`: same tenants, same order, same data sent, and one walk per pass, as before.
  - The walk is skipped only when every claimed schedule has `due`.
  - `due` is asked after the claim, once per claimed schedule and database. A throw, a rejection or an answer that is no list is
    logged with name and code only, and the next schedule goes on.
- **Callers.** `worker.ts` and `drain.ts` need no change; the drain already keeps a failing schedule pass away from the dispatch.
- **`defineSchedule`.** The refusals are those of the brief. An entry without `due` has the same three keys as before.
- **The tests can fail.** Nine rules were removed from `schedules.ts` one at a time (status, database, feature, once, lower case,
  uuid, limit, `tenantIds`, no walk). `schedules-due.test.ts` failed each time. The file was restored and compared byte for byte.
- **The builder's deviations.** All five are acceptable. `packages/db/test/database-b-env.ts` is outside "Owns" but needed: the
  check `db-access` allows those variable names only in `packages/db`.
- The change of `autobuild/steps/tads-checks.mjs` in the reviewed range is from the planning commit e9f327121, not from the builder.

## Commands run

- `tads-checks.mjs tests packages/jobs/test/schedules-due.test.ts`: 26 passed.
- `pnpm test packages/jobs`: 17 files passed, 1 skipped; 161 tests passed, 3 skipped (the builder's report has the same numbers).
- `git diff --exit-code $(git merge-base origin/main HEAD) -- packages/jobs/test/schedules.test.ts`: exit 0.
- `tads-checks.mjs` `free`, `scope`, `owed`, `verified`, `report`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Not run: the full `pnpm verify` (contract section 1), and the split run the builder reports.

## Known limits, left as they are

- **For the steps that write a `due` (TADSS05a, TADSS23).** `due` has no time limit of its own; one that hangs holds up the schedule
  pass of its process. It should be one short database call.
- When a plain schedule claimed in the same pass makes the walk fail, the whole pass throws, as before this step. The schedules with
  `due` are then asked at their next time. Their hints are not taken by then, so nothing is lost but one interval.
- `dueLimit` bounds the jobs, not the names that are looked up. A `due` that ignores its `limit` costs one `tenant_runtime` call for
  each extra name that is left out.
- A foreign tenant named by `due` is simulated in the test (`tenant_runtime` is answered by the test), as the builder's report says.
