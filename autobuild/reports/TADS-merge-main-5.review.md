**Verdict: PASS. The merge is right; nothing has to change before it is used. Two LOW remarks, no fault of `main` found.**

# Review of the merge 341b613845 (parents d2b9e38db8 and 2f26226093, base 37dc321c4c)

Independent: the reviewer did not make the merge. Read only; no test, no database, no migration was run.

## Findings

BLOCKER, HIGH, MEDIUM: none.

1. **LOW, `tools/test/count-baseline.json:164416`.** The baseline names the test "has 65 restore, 88 keep, ..."; the merged test is rightly called "has 66 restore, 88 keep, ..." (`packages/db/test/tenant-tables.test.ts:171`). `node tools/test/count.mjs --compare` would call the old title missing. Rename that one entry, or name it as a known rename when the baseline is next used. No workflow, and not `tools/verify.mjs`, runs the comparison. (`main` also renamed two tests that list groups and feature keys; that is `main`'s own.)
2. **LOW, `autobuild/kpi.json`, K1.** The text of the reading is this track's from before the merge ("172 of 172" tables, "80 of 80" jobs). It does not know `personal_users` and `personal.sweep`. The next full run writes it anew; until then it is no proof for the combined tree.

For later, no fault of this merge: the sweep and `forgetPersonal` (`packages/server/src/personal/`) touch the personal tables alone, by design. The ids of people in `ads_settings` (`terms_by`, `stopped_by`), `ads_changes` (`approved_by`) and `ads_plan_versions` (`by`) stay after a member leaves. The track that builds the erasure of one person has to decide on them.

## What was checked

- **Nothing lost or doubled.** By program over every path: the merge touches no file that neither parent touched and loses none; each file changed on one side only equals that parent. In all 23 files changed on both sides every line occurs as often as (parent 1 + parent 2 - base). The exceptions are the closing commas in `client-role.extras.json` and the one counted title. No conflict mark is left, and no new doubled heading in the four documents.
- **Counts.** `TENANT_TABLES` loaded and counted: 66 restore, 93 keep, 2 counter, 9 transient, 7 guard, 177 in all. 93 less the 2 of the feed and the 3 of payments is 88, as the test says; the case with 93 stands too. `client-role.extras.json`: 334 entries, none twice; each function in it exists in a migration and has its isolation input.
- **Tests.** No assertion of either side is gone or weaker. `client-functions.test.ts` has the cases and surface lines of both sides, `world.ts` plants the rows of both, `export-secrets.test.ts` and `export-delete.test.ts` hold both lists.
- **Where the sides meet.** `export-columns.ts`: the thirteen advertising tables, their hidden columns and their staff words stand beside the new cut of a restore's rows; `personal_users` stays out of the archive by its own list. `restore/versions.ts`: all advertising tables are `keep`, so its lists need none of them, and `personal_users` has no version. `restore/outside.ts` and `delete.ts` have the four platform tables of advertising that name a tenant; `personal_switch` names none. `contract-frozen.json`: all 54 sums recomputed, equal. Schedules: `personal.sweep` has no `due`, so it takes the walk over all tenants, which the change to `schedules.ts` keeps. Migrations: 4110 to 4119 and 4700, 4701 share no number and no object.
- **Personal tables.** The check passes on the merged tree; no advertising code names a personal table or imports personal code.
- **Isolation, sign-in, permissions, money.** No path was found that the combination opens. The new reader of the log leaves out personal rows unless staff ask; no advertising code reads the log through it. The limits, the journal and the money of advertising equal the track's parent.
- **Commands run.** 36 checks of `tools/checks` one by one, `frozen`, `migrations`, `db-access`, `auth-imports`, `job-account`, `automations-registered`, `region-sweeps`, `record-tables`, `feature-keys` and `personal-tables` among them: all ok. Types of `packages/db`, `jobs`, `server` and `server-admin`: no error.

## What was not checked

- No test ran, so the counts, grants and isolation cases are read, not seen green. The full run has to show it.
- The import rules (`dependency-cruiser`) did not run: called directly it refused the installed TypeScript. `.dependency-cruiser.cjs` was only compared as text.
- Not run: the checks `contract`, `e2e-gate`, `deploy-build`, `script-sandbox`, `selftest` and the few others that are not among the 36; lint; the browser suites.
- The content of each parent was taken as reviewed; only what the merge joins was judged.
