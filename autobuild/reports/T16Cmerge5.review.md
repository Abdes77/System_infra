approved: nothing of main is lost and no code has to change; two low findings, both in `tools/test/count-baseline.json`

# T16C · Review of merge 5 (3c552b5ac8: eedb7d48e2 and main 79c123d8e2, base 4117a99956), 30 December 2026

Reviewed by a reader who did not see the merge being made. Nothing was changed but this file. No frozen file differs from
`eedb7d48e2`. No test was run (the test database belongs to the builder), so what is said about tests below comes from reading and from scripts.

## Findings

1. **Low, open: the count baseline names five tests the merged tree does not have.** They came with the parent `eedb7d48e2`, not with the merge.
   `autobuild/reports/T16CS02b.md` says so; `T16C-merge-5.md` does not. 147,237 is the right sum of the entries, but not the number of tests
   of the merged tree. `node tools/test/count.mjs --compare tools/test/count-baseline.json <reports>` will fail on these five; neither
   `tools/verify*.mjs` nor `package.json` nor `.github` runs it, so `pnpm verify` does not see it.
   - `packages/db/test/tenant-tables.test.ts`: "... nine transient and eight guard" (now "ten guard").
   - `packages/records/test/documents/no-history.test.ts`: "no history: only the replaced entry says so, and no entry names keys yet" (now
     "... only the replaced entry and the stock ledger say so, and two entries name keys").
   - `packages/records/test/documents/triggers.test.ts`: the three cases of "a record table that is not in the registry yet"
     (`rt_stock_balance`, `rt_stock_entry`, `rt_stock_reorder`), taken out as the brief of T16CS02b orders.

   The cases T16CS02b added are missing too: all of `packages/db/test/documents/stock-guards.test.ts`, "registry stock" in `registry.test.ts`,
   the second case of `stock-ledger.test.ts`. So a loss of them would not be noticed.
   **Proposed change:** after the next whole green verify, take the entries of `tenant-tables`, `stock-guards`, `no-history`, `registry`, `triggers` and
   `stock-ledger` from its reports, set `tests` and `skipped` to the new sums, and say in the step report that the five titles went on purpose.
   `packages/db/test/platform/limits-text.test.ts` is missing in main's own baseline as well; the same run can add it.
2. **Low, open: `taken` in the baseline is not a time at which anything was measured.** It says `2026-12-30T03:00:00.000Z`; the merge was committed
   at 02:32:48 UTC. No script decides anything by it (`count.mjs --show` prints it). `sources` says rightly that the file was joined.
   **Proposed change:** line 2 to main's `"taken": "2026-12-29T22:30:40.027Z"`, or let the run of finding 1 write it.

## The points asked

1. **Nothing of main is lost.** Main changed 190 files (renames counted once), T16C 183. Every file only main changed is byte for byte
   main's; every file only T16C changed is T16C's; no file of main is missing; the one extra file is the merge report.
   Eight files were changed by both: `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `contract.test.ts`, `feature-keys.ts`, `features.ts`,
   `packages/i18n/locales/{en,ar-XB}.json`, `count-baseline.json`. In each, the lines main added and removed since the base are the lines the merge
   adds and removes against T16C, and the other way round, except for the joined title in `contract.test.ts` and the head and that title in the
   baseline. The two catalogues were also compared key by key: 4,773 keys, none wrong, none changed by both.
2. **Named files that only T16C changed since the base:** `export-columns.ts`, `retained.ts`, `versions.ts`, `assistant/rules/index.ts`, `tools/contract-frozen.json`.
   Main did not touch them, so there was nothing to join; they equal `eedb7d48e2`, and `frozen` passes.
3. **The five conflicts.** `FEATURE_KEYS`, `FEATURES` and the list in `contract.test.ts` have the same 114 keys in the same order, each once.
   The title of that case names both sides' keys and stands in the baseline under exactly that name. Main's `docs/DECISIONS.md` is an unchanged prefix.
4. **Rule of 292 (cron route).** I ran the sorting functions of `vitest.config.ts` over all 2,243 node test files, without Vitest: each is in exactly the
   one project its reasons give, and no shared file shows a pattern it does not undo. Eight shared files name the staff cron route. The seven that import
   the app are `node-fresh`; the eighth, `one-reporter.test.ts`, only names it and puts the job options back. None of the eight is T16C's, and no
   test file T16C changed names the route or the staff app. `cron.test.ts` and `parts.test.ts` put the job options back.
5. **The other new rules of 292.** Old rows (`holdOldRows`): T16C plants none; the entries of its ledger test are of 2026. Door rules: T16C has none.
6. **Main's new keys in lists of T16C.** The three keys start with `intake.`, which `server/src/testing.ts` and `billing/support.ts` leave out by prefix, beside
   T16C's `invoicing.core` and `inventory.*`. No catalogue lists titles of feature keys. Main's changes to connector lists touch no file of T16C.
7. **Counts in T16C's tests.** Main brings no table, tenant migration or procedure (one platform migration, data only), so the numbers in `tenant-tables.test.ts`, the lists of
   `rules.test.ts` and `billing-stage/matrix.test.ts` and the isolation inputs stand. The baseline: 145,460 (base) + 399 (T16C) + 1,378 (main) = 147,237.
8. **Migrations.** `0646_limits_text` (main) and `1605` (T16C) touch different tables. On a database that already has `1605`, `0646` runs late, which its own text allows.

## Claims of `T16C-merge-5.md`

Right: parents, five conflicts, order of the entries, the text of main in `docs/DECISIONS.md`, 147,237 as the sum of the entries, `check` and `frozen`. Missing: finding 1.
`typecheck` was repeated for `packages/server` only. That no test was run on the merged content is said openly; the next whole verify has to show it.

## What I ran

| Command | Result |
| --- | --- |
| `git show --cc`, `git diff` of both parents, the base and the merge, by script for every changed file | as in point 1 |
| `node tools/checks/run.mjs` (all checks and their selftest) | 0 |
| `node tools/test/count.mjs --show tools/test/count-baseline.json` | 3,355 files, 147,237 tests, 86 skipped, sums consistent |
| scripts of my own: entries of baseline and catalogues, projects of the test files, order of the feature keys | points 1, 3, 4, 7 |
| `tsc -p packages/server/tsconfig.json --noEmit` | 0 errors |
| `biome check .` | no errors (60 warnings, 45 infos) |

Not run: any Vitest file, `pnpm verify`, browser suites, `typecheck` of the other packages.

## What I read

- `T16C-merge-5.md`, `T16Cmerge4.review.md`, the end of `T16CS02b.md`, `CLAUDE.md`.
- Main's changes to `tools/test/vitest-projects.test.ts`, `vitest.config.ts`, the cron tests, `door/rules.test.ts`, `prune-test-tenants.test.ts`, `rebuild-grown.test.ts`, `packages/config`,
  the connector and source lists and `0646_limits_text.sql`; by search only: its `ARCHITECTURE.md`, `THREAT_MODEL.md` and `RUNBOOK.md`.
- T16C's changes to the files of points 2, 6 and 7, `1605`, and the start of `stock-ledger.test.ts`.
- Not read: the code of the Google and Microsoft sources and their tests, which came reviewed with 234 and are main's unchanged.
