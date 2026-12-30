# T17O merge 4: main b7b7de539b (pull request 304: TUI08, TIP1, TSI1, TVSP2, the keeper's repairs) into claude/final-build-t17o

Merge commit: 4dfd2fc682 (parents bea27a870b and b7b7de539b). Nothing was pushed. The first half (everything that needs no database) was done on the merge commit; the second half (migrations, tests, the phases of verify) on ecfc52bf0f, after T17OS04 and its repair were in. Its results stand under "Second half: results".

## Conflicts (19 files; main's entries first, T15I's and ours last)

| File | Resolution |
| --- | --- |
| `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` | ours whole; `HANDOVER_T17O.md`, `reviews-pending` and our files in `autobuild/steps` are unchanged too (`git diff bea27a870b` is empty for them) |
| `autobuild/FABLE_OWED.md`, `FINDINGS.md`, `docs/KPI_LOG.md` | both sides, main's rows first |
| `docs/DECISIONS.md` | both sides, main's first, then "track T15I", then "track T17O" as the last heading, with one new line for this merge |
| `docs/OPEN_QUESTIONS.md` | main's sentence with C15I-1 added; 97 + 3 (main) + 1 (T15I) = 101 questions |
| `packages/config/src/feature-keys.ts`, `features.ts` | `automations.trials`, `automations.replay`, then `purchasing.orders` |
| `packages/api-contract/test/contract.test.ts` | the same order in the list; the title names the keys of both sides |
| `packages/db/test/client-role.extras.json` | both sides, main's four entries first; 305 entries, none twice |
| `packages/db/test/tenant-tables.test.ts` | added up: 65 + 1 = 66 restore, 69 + 1 = 70 other keep (75 in all), 7 + 5 = 12 guard, two counters, nine transient |
| `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` | all three exclusions, main's first |
| `packages/server/test/isolation/world.ts` | both blocks: main's row of `automation_units`, then T15I's invoices |
| `.dependency-cruiser.cjs` | `automations`, `purchasing`, `stock` |
| `tools/test/count-baseline.json` | merged as JSON, key by key: 146,838 + 456 + 1,215 = 148,509 tests in 3,371 files, equal to the sum over the files; the feature-key title once, as merged |

`tools/contract-frozen.json`: `pnpm contract:record` while the merge was open answered "nothing to record". Main changed `packages/config/test/contract/helpers.ts` only; no frozen file was changed on both sides. `autobuild/kpi.json` is main's (our side had not changed it).

## Silent conflicts

34 files were changed on both sides; 15 merged by themselves and were read or compared:

- **Migrations:** main brings 4400, 4401, 5980 to 5989 (platform) and 4402 (tenant). None replaces a function that 1520, 1521 or 1700 to 1702 make, and none of ours replaces one of main's.
- **Tables:** `TENANT_TABLES` holds 164 (158 of main, six of T15I and T17O). The kinds counted from the code equal the numbers in the test. `lifecycle/export-columns.ts` has every new table. `automation_units` has no version column, so `restore/versions.ts` needs nothing.
- **Feature keys:** 116 in `FEATURES`, `FEATURE_KEYS` and the list of the contract test, in the same order.
- **Texts:** `en.json`, `ar-XB.json` and the assistant's `en.json` compared key by key with both sides: 0 wrong, and both languages hold the same 6,309 keys.
- **Lists of procedures and jobs:** `settings.module.list` has its assistant rule and its place in the billing matrix; `registerServerJobs` registers both new jobs.
- **Settings:** no `invoicing` or `purchasing` module is in the settings registry, so main's new page of module settings needs no title from us.

## Repairs

None were needed: typecheck, lint and the checks that ran had no red one.

## Commands

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install` | 0 | the lock file was up to date |
| `pnpm contract:record` | 0 | nothing to record |
| `pnpm typecheck` | 0 | 58 of 58 |
| `pnpm lint` | 0 | warnings and notes only |
| 48 of the 49 entries of `tools/checks/index.json`, one by one, on the merge commit | 0 | all but `deploy-build`; `neutral-words`, `automations-registered`, `design-colors`, `frozen`, `assistant-actions`, `migrations` and `selftest` (275 fixtures) among them |
| `git diff --name-only --no-renames --diff-filter=D origin/main HEAD` | 0 | empty: nothing of main is missing, the 52 files of TUI02 and TUI09 included |
| the same against bea27a870b | 0 | `autobuild/specs/TIP1/SPEC.md` and `autobuild/specs/TSI1/SPEC.md`, which main moved to `autobuild/archive` |
| `node tools/checks/frozen.mjs --reviewed` | not 0 | the 9 lines of merge 3, no new one |

`node tools/verify.mjs --only <phase>` was not used: it starts with `tools/db/ensure.mjs`, which connects to PostgreSQL as its superuser and may run `db:setup`. The commands of the phases were run without it. `pnpm check` as a whole was not run, because `deploy-build` makes and migrates a scratch database.

## Second half: what was planned

1. `pnpm db:migrate` and `pnpm db:migrate --target test`. 1520, 1521 and 1700 to 1702 are unchanged by this merge, so databases that hold them as they are on the branch need not be made anew. The next run of vitest brings `multi` and `moved` up by itself. **From then on the shared databases hold `tenant.automation_units` and 13 migrations that the old branch head does not know**: tests there that compare the database with the lists can be red until the builder's branch holds this merge.
2. `node tools/verify.mjs --only check` (it runs `deploy-build`), then `--only typecheck` and `--only lint`.
3. `npx vitest run` on:
   - `packages/db/test packages/api-contract/test packages/config packages/jobs/test packages/intake/test packages/i18n packages/industry-packs packages/purchasing packages/stock`
   - `packages/records/test/documents packages/records/test/owner packages/permissions/test/contract packages/permissions/test/matrix packages/runtime/test/invoicing packages/blocks/test/invoicing`
   - `packages/server/test/isolation`
   - `packages/server/test/{invoicing,purchasing,finance,assistant,assistant-files,automations,billing,billing-stage,export,shell,knowledge,background,record-jobs}` and `packages/server/test/{crm-template,crm-invoice-reach}.test.ts`
   - `packages/server-admin/test/{lifecycle,restore,export-delete,automations,plans,trials}` and `packages/server-admin/test/{invoicing-upgrade,crm-upgrade,crm-upgrade-today,crm-upgrade-quote-lines}.test.ts`
   - `tools/seed tools/test tools/checks/test tools/kpi/test`

## Second half: results

Run on 30 December 2026 on ecfc52bf0f (`T17OS04: a draft receipt cannot outlive its order`), one vitest run at a time under the shared lock.

`pnpm db:migrate`: 13 files applied to `erp_dev` (4400, 4401, 4402, 5980 to 5989), exit 0. `pnpm db:migrate --target test`: nothing left to apply, exit 0 (an earlier test run had brought `test`, `multi` and `moved` up).

| Group (numbered as run) | Exit | Test files | Tests |
| --- | --- | --- | --- |
| 1. db, api-contract, config, jobs, intake, i18n, industry-packs, purchasing, stock | 0 | 426 passed, 1 skipped | 17,493 passed, 3 skipped |
| 2. records (documents, owner), permissions (contract, matrix), runtime and blocks (invoicing) | 0 | 54 passed | 19,093 passed |
| 3. `packages/server/test/isolation` | 0 | 91 passed | 4,865 passed |
| 4. the folders of `packages/server/test` named above, `crm-template`, `crm-invoice-reach` | **1** | 3 failed, 167 passed | 3 failed, 4,335 passed, 109 not run |
| 5. the folders and files of `packages/server-admin/test` named above | 0 | 66 passed | 948 passed |
| 6. `tools/seed tools/test tools/checks/test tools/kpi/test` | 0 | 104 passed | 2,788 passed |
| 7. added for the changed template: `server/test/device`, `crm-template-reach`, `crm-quote-lines`, `server-admin/test/crm-panels-upgrade`, `records/test/links`, `builder/test/schema-editor` | 0 | 21 passed | 341 passed |

`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, after the repair below: exit 0 each.

### The red ones of group 4

1. **Ours, repaired.** `packages/server/test/assistant/grounds.test.ts:335` (whole file, 108 cases not run): `expected [ 'rt_invoice', …(6) ] to deeply equal [ 'rt_invoice', …(2) ]`. The closed list of the types with a table of their own did not have the four of T17OS04; that step had not run the file. The four names were added and the list stays closed; the rows of these tables are read by the loop that was there. Afterwards alone: 108 passed, exit 0.
2. **Main's, not repaired.** Two billing files that disturb each other when they run at the same time:
   - `packages/server/test/billing/advance-notices.test.ts:153` ("one sweep stores the changed states …"): `expected [] to deeply equal [ 'past_due:2026-12-30:d0' ]`; and `:282` ("each reminder, the trial reminders, …"): `past_due:2026-12-30:d0: expected { … } to match object { sent: true, attempts: 1 }`, `sent` was false.
   - `packages/server/test/billing/ended-debt.test.ts:186` ("goes the whole way: …"): `expected [] to deeply equal [ …(2) ]`, no mail came.
   - Each alone: 9 of 9 and 7 of 7 passed, exit 0. The two together, nothing beside them: red again (3 failed, exit 1; one of them another case of `advance-notices`, "a notice paid meanwhile is marked sent without a mail"). So it is not load.
   - Cause, by reading: both sweep with `runBillingAdvance`, which skips when the platform's one cursor `billing.advance` (`packages/server/src/billing/advance-job.ts:163`) is less than ten minutes from its start. Each file takes its clock from that cursor once (`sweepClock`, `advance-support.ts:117`), so a sweep of the other file makes it skip. `billing/advance-job.ts` and both test files are main's, unchanged by us. The repair is a lock or a cursor of its own per test file; any full run in which the two meet can be red.

## Not verified

- No browser suite, KPI, slow test (`*.slow.test.ts`) or full `pnpm verify` was run on this merge, and no independent review of it was done. Test folders outside the seven groups were not run on it.
- Group 4 was not repeated as a whole after the repair of `grounds.test.ts`; only the files that were red were.
- `tools/test/count-baseline.json` still has two old titles of `packages/db/test/tenant-tables.test.ts` ("74 keep", "65 restore, 69 keep … seven guard"): main's own baseline has them too. It does not hold T15I's new test files, nor `operational-lines.test.ts`, `isolation/part-17.test.ts` and `purchasing/support.test.ts` of this track, as before the merge. `count.mjs --compare` names the two titles until T17OS21 writes it anew.
- `frozen.mjs --reviewed`: seven lines are old merge lines of main (`docs/DECISIONS.md` 3815 to 3819, 3845, 3870) whose merges it cannot find; this clone is shallow, which is the likely cause, not proven. Two are the review reports of T17OS02 and T17OS03, which wait in `autobuild/reviews-pending`.
- K1 has to be measured anew: `autobuild/kpi.json` holds main's figure, and the merged tree has 164 tables.

## Findings about T15I

- Low: `packages/server/test/invoicing/settings.test.ts` mocks a module without the undo block of `docs/HOWTO.md` ("What a new test file shares"). Whether `vitest.config.ts` gives it a process of its own for that was not looked at. T15I's file, not changed.
