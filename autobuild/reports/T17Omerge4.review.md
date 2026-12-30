Verdict: approved, for the half that needs no database. The merge lost, doubled or changed nothing of either side. No must. One should, for the second half. The approval holds for the pull request only once the database half is green.

# T17O, merge of main at b7b7de539b · Review

Read: merge commit 4dfd2fc682, parents bea27a870b (T17O with T15I) and b7b7de539b (main), merge base 287ac68c80, with `git show --remerge-diff`; report `autobuild/reports/T17Omerge4.md` at c1139f6a04. For question 8 also T17OS04 (db713a19df) and its join 04d2150cb5, which was committed while this review ran.

Code changed: no

## Found

### Must

None.

### Should

1. **The test list of the second half leaves out files main changed that read what both sides feed** (`autobuild/reports/T17Omerge4.md:58-65`). Add to it:
   - `packages/server/test/jobs/accounts.test.ts`: reads every registered job; main adds `automations.results`, T15I `invoicing.recalc`. By reading, it holds (`packages/server/src/invoicing/jobs.ts:27` names the account `records`).
   - `packages/server/test/procedures`, `packages/server/test/{signup,device,inbox/ai}`, `packages/server-admin/test/{overrides,fleet,tenants}` and `packages/server-admin/test/json-encoding.test.ts`: main changed them or their support, and most make a workspace from the CRM template, which T17OS04 changes.
   - A full `pnpm verify` at exit 0 covers all of this.

### Notes

1. `autobuild/HANDOVER_T17O.md:21` says the merged tree has 163 tenant tables; since this merge it has 164. `autobuild/kpi.json:6` is main's reading (157 of 157), so K1 says nothing yet about the six tables of T15I and T17O. The report says so too.
2. `autobuild/HANDOVER_T17O.md:9-10` still lists the merge of main as the next thing to do. Its first half is done.
3. Main has TUI08's `plan.json`, `state.json`, `SPEC.md` and `PLAN_REVIEW.md` directly under `autobuild/`, where the merge base had none of the four, and there is no `autobuild/archive/TUI08`. "Ours whole" is right for the branch. If TUI08 has not archived them when T17O's pull request goes in, that request replaces or deletes them in main. Look at this at the closing, beside the check for deleted files that the hand-over already names.
4. `tools/test/count-baseline.json:160090` and `:160094` keep two old titles of `tenant-tables.test.ts` ("74 keep", "65 restore, 69 keep"). Main's own baseline has them; the report names them. T17OS04 renames five more titles. T17OS21 writes the file anew.
5. The report's open finding about `packages/server/test/invoicing/settings.test.ts` can be closed: `nodeIsolationReasons` of `vitest.config.ts` answers "mocks modules" for it, so it runs in a process of its own and can leave nothing behind.
6. The report's "likely cause, not proven" for seven of the nine lines of `frozen.mjs --reviewed` was proven in the review of merge 3 (question 6 there). The nine lines are the same now.

## The eight questions

1. **Lost, doubled or changed: no.** 34 files were changed on both sides: the 19 conflict files and 15 that merged by themselves.
   - Every line of the 30 that hold both sides was counted against base, ours and main. The only differences are the intended joins: two test titles, the key filters in `testing.ts` and `billing/support.ts`, a comma in the extras list, the sentence that counts the questions, one new line in `DECISIONS.md`, and the sum with one title in the baseline.
   - The other four are ours whole. Every file changed on one side equals that side.
   - The three text catalogs (6,309, 6,309 and 489 keys) have no wrong key, and both languages hold the same keys.
2. **Run files: right.** `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`, `HANDOVER_T17O.md`, `reviews-pending` and our files in `autobuild/steps` equal bea27a870b. No file of main is missing. Against ours only `autobuild/specs/TIP1/SPEC.md` and `autobuild/specs/TSI1/SPEC.md` are gone, which main moved to its archive.
3. **Isolation and rights: both sides are there.**
   - `TENANT_TABLES` counted from the code: 164 = 66 restore, 75 keep, 12 guard, 9 transient, 2 counters; the numbers in `tenant-tables.test.ts:158` and `:163` are these. 70 is 75 less the five counted apart.
   - The client role's extras are exactly the union of both sides: 305, none twice.
   - `isolation/world.ts` has main's rows and T15I's, each once.
   - `tenant.automation_units` stands wherever such a table must: `tenant-tables.ts:244` (keep), `schema/tenant.ts`, `export-columns.ts:39` with all 18 columns of the migration, `tenant-rows.ts:1379`, the extras (`:301`), `world.ts:1393`, retention and deletion. `restore/versions.ts` rightly does not name it: that list is for tables of kind `restore`.
4. **Migrations: no clash.** 1520, 1521 and 1700 to 1702 create two functions (`invoicing_payment_change`, `document_line_guard_op`) under names of their own, and their triggers, grants and `revoke delete` concern their own tables only. Main's 4402 makes one table. Its platform migrations 4400, 4401 and 5980 to 5989 touch the platform schemas only; the three replacements among them (5983: one function, 5985: one function and two triggers) concern billing.
5. **Feature keys: right.** 116 in `FEATURES` and `FEATURE_KEYS`, in the same order; the list of the contract test agrees (its test passes). `automations.trials`, `automations.replay` and `purchasing.orders` are described as off unless granted, are left out of the plan's features in both test helpers, and stand in no migration.
6. **Documents and manifests: right.**
   - `DECISIONS.md`: main's sections, then T15I, then T17O last, no line lost; the merge line (`:18016`) is true. T17OS04's join keeps it once, before that step's lines.
   - `OPEN_QUESTIONS.md:11`: the ids named in the sentence add up to 101.
   - `FABLE_OWED`, `FINDINGS`, `KPI_LOG`: main's rows, then ours, none lost or doubled.
   - `count-baseline.json`: 148,509 tests and 89 skipped in 3,371 files equal the sums over the files; compared key by key, only the joined title and the sum differ; no file it names is missing.
   - `contract-frozen.json`: all 54 hashes match. Main changed one frozen file (`packages/config/test/contract/helpers.ts`), our side five others, so there was nothing to record.
7. **Nothing was weakened.** The merge adds no skip, no looser limit and no removed case of its own. The changed counts are the exact sums.
8. **No file found that T17OS04 turns red.**
   - Main and T17OS04 changed only `docs/DECISIONS.md` both.
   - Of the 216 test files main added or changed, those that reach the CRM template were looked through for closed lists or counts of types, roles or fields. None has one. The nearest: `isolation/world.ts:814` finds a field by type and column; `isolation/inbox.test.ts:170` names the viewer role by its id; `procedures/records.test.ts`, `shell/entries.test.ts` and `shell/plan-entries.test.ts` name `admin`, `sales` and `viewer`, not all roles.
   - `packages/industry-packs` does not read the CRM template. The new check `neutral-words` does read `templates/` and is green with T17OS04's files.
   - This is from reading; the files that need a database were not run.

## Ran

In private copies, which are deleted; nothing was written to either worktree.

- On 4dfd2fc682: 48 of the 49 checks of `tools/checks/index.json`, one by one, all green; `biome check .`, no error; `frozen.mjs --reviewed` exit 1 with the nine lines of the report.
- On c1139f6a04 joined with T17OS04 (the same code as 04d2150cb5): the same 48 checks, all green; typecheck 58 of 58.
- On the same code, tests that open no database: 80 files, 7,746 tests, all passed: the template tests of `packages/config`, `field-options`, `packages/api-contract`, `packages/i18n`, `packages/industry-packs`, `packages/purchasing`, `packages/stock`, the invoicing tests of `packages/runtime` and `packages/blocks`, four new page tests of `apps/client`, `crm-seed`, `value-for`, `neutral-words`, `vitest-projects`, `knowledge-extract-requests`, `settings-module/catalog`, `without-ids`. They ran with a config of their own that has no global setup, and without any network, so the shared test database could not be reached or migrated.
- One read-only question to GitHub: main still stood at b7b7de539b.

## Not checked

- Everything that needs the database: the migrations on a real database, the check `deploy-build`, `tools/verify.mjs`, the isolation, restore, export, billing, invoicing, purchasing and assistant suites. In particular that the columns and rights of `automation_units` and of our six tables equal the catalog was only read, not run.
- The browser suites, the KPI runs and a full `pnpm verify`.
- The content of main's tracks and of T17OS04 by themselves; T17OS04 has its own review.

Open: should 1 (the files to add to the second half); then the database half itself
