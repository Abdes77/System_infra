STATUS: DONE

# T15U: merge of main b7b7de539b (bundle 12: TVSP2, TSI1, TIP1, keeper repairs 18)

Parents `8719eea1bf` (T15U, with the repair of T15US06) and `b7b7de539b` (main). Base `e7da8fba17`. Both sides changed 26 files; 12 had a conflict.
`autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`, `steps/**` are ours, unchanged.

## Conflicts and resolution

| File | Resolution |
| --- | --- |
| autobuild/FINDINGS.md, docs/KPI_LOG.md, docs/DECISIONS.md | both: main's lines, then this branch's (by script); two `- T15U merge 6` lines at the end of DECISIONS.md |
| api-contract contract.test.ts, config feature-keys.ts, features.ts | main's `automations.trials`, `automations.replay`, then `invoicing.core`, `finance.tax_provider`; the title of the test names all four |
| db client-role.extras.json | both |
| db tenant-tables.test.ts | counted: 68 `restore`, 75 `keep` (70 beside the five counted elsewhere), 8 `guard`, 9 `transient`, 2 `counter`, 162 in all |
| server/src/testing.ts, test/billing/support.ts | both exclusions: `automations.*` and our two keys; `finance.periods` once |
| isolation/world.ts | both: main's row of `automation_units`, then our invoices, payment and US entity |
| tools/test/count-baseline.json | joined by file and by test name, not by line; then the 721 files run here written new with `count.mjs --write`. The totals are computed from the entries |

`kpi.json`, `suites.json` are main's. `pnpm-lock.yaml` joined by itself; `pnpm install` changed nothing.

## What broke without a conflict

Nothing. Looked for by script:

- Lines a side added that the result lacks, over the files both changed: only retitled tests and lines whose end changed (`,` to `&&`).
- Keys twice in an object, in every changed JSON file (catalogs, manifest, kpi, suites, baseline): none. Feature keys and tenant tables twice: none.
- Migrations: 289 files. Main brings 4400 to 4402, no number of ours. Numbers that are there twice are main's own (`0646`, `3600` and older).
- Main's two new checks, `automations-registered` and `neutral-words`, are green on this branch's code and texts without an exception of ours.
- Test names of either side that are nowhere in the new baseline: retitled ones only. 48 test files of main that are neither slow nor replica have no entry; main's baseline lacked them too, and they were not run here.

## Commands

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install` | 0 | lock file unchanged |
| `pnpm db:setup`, `pnpm db:migrate`, `--target test`, `pnpm check:migrations` | 0 | 3 files applied to each; 289 files |
| `pnpm contract:record`, `node tools/checks/frozen.mjs --reviewed` | 0 | nothing to record; 54 files, reviewed |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | 0 | selftest 275 fixtures of 48 checks |
| `pnpm test` packages/{i18n,config,api-contract,jobs,db}, tools/{checks,test} | 0 | 380 files, 1 skipped; 8,656 passed, 3 skipped |
| `pnpm test` server/test/{invoicing,billing,export,automations,knowledge,finance}, runtime/test/invoicing, server-admin invoicing-upgrade and automations | 0 | 109 files; 2,792 passed, 1 skipped |
| `pnpm test` packages/server/test/isolation | 0 | 90 files; 4,860 passed |
| `pnpm test` server-admin/test/{restore,lifecycle,export-delete,overrides}, server/test/{jobs,background}, tools/kpi/test, and the files whose baseline entry both sides changed | 0 | 141 files; 2,809 passed |
| `pnpm test:e2e e2e/a11y/formulas.spec.ts` | 0 | 5 passed, "QU05.28: without the feature" among them |

No test was red, none was changed beyond the joined lists. Not run here: the whole suite, the other browser suites, K1, K2, K4 (GitHub, and the steps that own them).

## Briefs that no longer match

- **T15US07, 09, 12, 13, 14, 16:** nothing new from this merge.
- **T15US08:**
  - The schedule of `invoicing.taxRetry` must be accounted for in `packages/server/src/automations/exceptions.json` (`schedules`: the job's name, with a reason of at least 20 characters), or `pnpm check` is red (`automations-registered`). A new entry of its own is better than main's "housekeeping: decides nothing about a customer", because the job posts invoices. It asks no model, so it is not registered as an automation. The file belongs in "Owns".
  - `packages/server/test/jobs/accounts.test.ts` holds the exact lists by account: `waits` needs `invoicing.taxRetry`, and the comment "only these two" changes. This was so before the merge, but the brief lists the file only under "Read" and "Done when"; it belongs in "Owns".
- **T15US10:** the same exact lists. If the job takes `settles`, it needs its line there and its reason in `SETTLES` of the same file; `records` needs none. It has no schedule, so no line in `exceptions.json`.
- **T15US11** (and every step that writes text or code): `neutral-words` refuses words of an industry (vehicle, boat, dealer, fuel, plate, ...) in code, file names and catalogs outside `packages/industry-packs`. Tax classes and examples need neutral words.
- **T15US15:** the floor of the browser suite is main's 237 now (it was 217). Main's K1 reading grew to 4,704 cases, which weighs on its 240 s. On a session's machine vitest runs three workers on four CPUs now, so times are not comparable with earlier readings.

Deviations: none.
Skipped: none.
