STATUS: DONE

Merge: 28cb76f035, main 2f26226093 (bundles 13 to 15 and TADY: T20D, TUI18, TPO10, TADY, TUP5, TSHO18, keeper repairs 19 to 22) into 9be1f77031.
Commit after it: 61ed327ea8, the test-count baseline. Neither is pushed. No product code needed a repair.

S08b's work is back in the tree, uncommitted and unstaged. No test failed in any run. The full `pnpm verify` was not run; it is owed, as is S08b's own.

## Look at these first

1. **Git moved our run files without a conflict; repaired inside the merge commit.** Main archived TUI08, which removed `autobuild/plan.json`, `state.json`, `SPEC.md` and `PLAN_REVIEW.md`. Git took that as a rename, wrote our four files into `autobuild/archive/TUI08/` and deleted them in `autobuild/`. The archive is main's again and the four files are ours byte for byte. **It will happen again** at a later merge if main archives another run at the root of `autobuild/`.
2. **`node tools/checks/report.mjs --extras` ends with exit 1, and does so on main's own files too.** `docs/acceptance/suites.json` says `kpi:k1` and `kpi:k2` failed (stopped at their time limits, 29 December), while the first rows of BUILD_REPORT say "pass". With main's BUILD_REPORT it names `test:e2e` as well; our row of merge 6 settles that one. I changed nothing. It is not part of `pnpm check`, but S13b's "Done when" asks for exit 0.
3. Main's repairs of `ended-debt` and `lock-order` (a831a084de, d460ba0d34) are in. `ended-debt` was green in the one run here that had all of `test/billing` in it. That is one run, not a proof.

## Conflicts

The 19 expected files. Main's entries first, ours last, where nothing else is said.

- `FINDINGS.md`, `DECISIONS.md`, `RUNBOOK.md`: both.
- `feature-keys.ts`, `features.ts`, `contract.test.ts`: main's four `personal.*` keys, then our three `sites.*`; the test's title names both.
- `schema/tenant.ts`, `client-role.extras.json`, `tenant-rows.ts`, `modules.ts`, `en.json`, `export-delete.test.ts`: both.
- `automations/exceptions.json`: `personal.sweep`, then `sites.clean`; main's new group of `advertising.funds` stands.
- `tenant-tables.test.ts`: counted again and proven by the test: 66 restore, 86 keep (81 without feed and payments), ten transient, two counters, seven guard.
- `ar-XB.json` and `docs/SETTINGS.md`: written by `pnpm i18n:test-language` and `pnpm settings:docs`. `contract:record` had nothing to record.
- `billing/support.ts`: main's version (the list is `PLAN_FEATURES` now), with the line that leaves out `sites.*`. `testing.ts`: one comment, joined.
- `registry.test.ts`: one comment, joined; every assertion of both sides stands.
- `count-baseline.json`: main's with ours, then the counts of 879 files run here, put in by `count.mjs --write` and a script. Now 153,239 tests, 89 skipped, 3,563 files. The files S08b changes keep their old counts and its new file is not in it; that belongs to S08b's commit.

`autobuild/steps/TWS1*`, `reports/TWS1*` and `handoff/TWS1/` are ours unchanged. The steps and reports of TUI08 are gone, as main archived them. `ab.mjs`, `RULES.md`, `ORCHESTRATOR.md`, `COORDINATION.md` and `coord.mjs` are main's.

## Files both sides changed (49), looked at line by line with a script

No line of either side is missing without a reason. Replaced were only:

- Main's: the sums and titles in `tenant-tables.test.ts` (4) and `contract.test.ts` (1), two commas in JSON lists, the comments of `testing.ts` (1) and `registry.test.ts` (2).
- Ours: the same sums and titles (5), the comments (3), and in `billing/support.ts` the old place of the `sites.*` line and its comment.

Test titles of the baseline that no longer exist all count or list something (tables, limits, groups, slices of the procedure list). Those not ours are in files that are main's byte for byte. `packages/site`, `sites/door` and `packages/server/src/images` equal main. No file of TWS7 or TWS18 was changed.

## Migrations

- Came in: platform 4106, 4172, 4173, 4701; tenant 2001, 4105, 4107, 4108, 4109, 4700.
- **Tenant 3811 to 3814 and platform 5990 (`workspace_end`) did not come in.**
- By script over all migrations: none that came in defines a function, view, trigger, policy or table that one of ours defines. The three functions ours redefine (`provision_tenant`, `domain_request`, `portal_domain_request`) have ours as their last word, and both databases hold our text. No new migration was needed. `placement.test.ts` passed.
- `erp_test` was dropped and built from nothing; `erp_dev` was migrated in place (10 files), as in merges 5 and 6. Both hold the same 296 functions, by a hash of their text.

## What came in that touches websites

- **Nothing in the code of websites itself.**
- **Lists over all tables, features, modules and schedules** know ours: restore kinds, export columns, client-role rights, isolation inputs, settings modules, `automations-registered`. Checks and tests are green.
- **The website chat (TUI18, `packages/inbox-widget-chat`):** the script a customer's website loads. Nothing of ours loads it yet.
- **Public links (T20D):** a page of one record on the portal, not on a website's host. It shares no table or function with our private links.
- **Deletion waits for advertising money (TADY):** a closed workspace can stay closed for weeks before it is deleted. Its website stays off for that time, since closed means what it did.

## The step's work, before and after

The same 96 files. A script compared the patch of before with the patch of now:

- 89 files are byte for byte the same, `autobuild/state.json` among them.
- `.dependency-cruiser.cjs`, `docs/DECISIONS.md`, `packages/db/src/index.ts`, `pnpm-lock.yaml`, `tools/checks/layout.mjs`: the step's change is the same, at another line.
- `packages/db/test/write-path/exports.test.ts`: the same lines; what stands beside them is main's.
- `packages/server/test/assistant/setting-card.test.ts`: the one conflict of the stash. Main added a case at the same place; both cases stand, main's first.

The test runs changed nothing in it. The stash is dropped. Copies: `s08b-before-merge.patch`, `s08b-before-merge.tar` and `state.json.s08b-before-merge` in `/tmp/claude-0/s/512176328593/scratchpad/`; the patch now is `s08b-final.patch` there.

## What was run

On the merged tree with S08b's work in it, unless said otherwise. Vitest without `--project`, on 4 processors, one run at a time.

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install --frozen-lockfile` | 0 | up to date |
| drop `erp_test`, `pnpm db:setup`, `pnpm db:migrate` | 0 | see Migrations |
| `verify.mjs --only typecheck`, before the merge commit, without S08b | 0 | |
| `verify.mjs --only typecheck` | 0 | |
| `verify.mjs --only lint`, `--only check`, again after 61ed327ea8 | 0, 0 | self-test 308 fixtures of 49 checks; `deploy-build` 4 functions; `layout` 5 apps |
| `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` | 0, 0 | 54 frozen files |
| `report.mjs --extras` | 1 | point 2 |
| `server/test/sites`, `settings-module`, `setting-card.test.ts`; `tools/build/test`, `tools/test`; `packages/config`, `packages/i18n`; `api-contract/test/contract.test.ts`; `server-admin/test/export-delete` | 0 | 154 files, 3,145 passed |
| `packages/db/test` (with `regions/placement.test.ts`) | 0 | 232 files, 5,412 passed |
| `packages/server/test/` `isolation`, `automations` | 0 | 101 files, 5,205 passed |
| `packages/server/test/` `billing`, `billing-stage`, `domains`, `portal`, `personal`, `assistant`, `regions`, `jobs`, `middleware`, `request-path`, three single files; `packages/jobs`, `settings-registry`, `automations` | 0 | 212 files, 5,122 passed, 3 skipped |
| `packages/server-admin/test/` `settings-presets`, `lifecycle`, `restore`, `tenants`; `apps/admin`; `apps/client/test/module-settings*`; `server/test/shell`; `packages/site`; `tools/checks`; `packages/api-contract-admin` | 0 | 180 files, 4,154 passed |
| `tools/test`; `packages/server/test/` `isolation-jobs`, `security`, `signup`, `live`; `packages/permissions`; `records/test/rollup` | 0 | 109 files, 22,449 passed; the 33 files of `live` (67 tests) skip themselves without an account |
| the 36 test files that `tools/contract-frozen.json` names | 0 | 36 files, 3,791 passed |
| `tools/test`, after the baseline | 0 | 14 files, 285 passed |

`erp_dev` has 5 tenants, the newest from 06:53, before this work: no test reached it.

Not run: the full `pnpm verify`, every browser suite, every `kpi:` command, `*.slow.test.ts` and `*.replica.test.ts`, and the test files of the packages not named above (most of `apps/client`, `packages/records`, `packages/blocks` and more).

## For the chain session

- **S10:** `minPassed` of `test:e2e` is 260 now, so "260 to 261". The last recorded run (2,105.7 s of 2,400) had 237 tests, so the room has to be measured first.
- **S13a:** `test:a11y` asks for 61.
- **S13b:** point 2. `Deploy:` stays platform 4500 to 4502 and tenant 4502 to 4508.
- **S08b's commit** puts its files into the count baseline.
- **For the full verify:** `erp_test` holds 887 tenants of these runs, so build it anew. `server-admin/plans/row-version` still needs the plan `standard`; it was not run here.
- **Review:** I wrote no code of tenant isolation, sign-in or permissions. The joined lists of tables, rights and keys belong to the track's one isolation review.

## Left behind

No process of mine runs. No left-over test database was dropped, because there was none: the four whose names begin with `erp_test` are the standard ones of `packages/db/src/env.ts`.

Deviations: `erp_dev` was migrated in place. The rest is said above.

Skipped: none.
