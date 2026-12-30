STATUS: DONE

Merge: c44f32b00d43196cc3912003c4eece0cd7badf0c, main 79c123d8e2 into 672bf1cf40 (S08c closed, hand-over written).

One commit after it: 46154106ec, the test-count baseline. Both are pushed. No product code needed a repair.

There is no `Verify:` line: the full `pnpm verify` was not run.

## Look at these first

1. **No new migration was needed.** Main's `0646_limits_text.sql` only changes data. No function, view or trigger is replaced by both sides (compared by script over all migrations). The last word on `provision_tenant` is still our 4502.
2. **The red-by-order test of merge 4 (point 4 there) is repaired in main:** the shared door rule `constructor` is gone from `door/rules.test.ts`.
3. **Main has moved on since:** `origin/main` is at 287ac68c80 (TUI05, pull request 295). Not merged; the task named 79c123d8e2.

## What was run

`erp_dev` was migrated in place, not rebuilt as in merge 4, so that 0646 ran late, as it will on a database that is in use: 1 file applied. `erp_test` was dropped, set up again and migrated from nothing by the start of the tests, because `pnpm db:migrate` alone reaches `erp_dev` only. Afterwards both hold the same 267 functions, compared by a hash of their text.

| Command | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | done |
| `verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each, on 46154106ec |
| `frozen.mjs --reviewed` | exit 0, "54 frozen files match the manifest and are reviewed" |
| `e2e-gate.mjs --reviewed` | exit 0, "0 recorded exceptions are reviewed" |
| `report.mjs --extras` | exit 0, `report: ok` |
| `node .tmp/prot.mjs` | `missing now: none` for all 21 steps; four times "touched protected: none" |
| `page-data-settings.test.tsx`, alone, first | 65 passed |
| `packages/db/test` | 5,141 passed |
| `packages/` config, api-contract/test, egress, i18n, intake-files | 3,693 passed, 3 skipped |
| `packages/server/test/` sites (with the door), images | 635 passed |
| `packages/server/test/` isolation, isolation-jobs | 4,744 passed |
| `packages/server/test/` connectors, intake | 8,435 passed |
| `packages/server-admin/test/` export-delete, cron, fleet, revenue | 271 passed |
| `apps/client/test/sw-navigate.test.ts` | 10 passed |
| `tools` (with `tools/checks`) | 5,101 passed |

The tests ran once, on the merge commit, without `--project`; no test failed. After them only the count baseline changed; `tools/test` was run again with it: 244 passed.

Not run: the full `pnpm verify`, `test:e2e`, `test:a11y`, `test:pwa` (main changed the service worker and added a case there), every `kpi:` command, the `*.slow.test.ts` and `*.replica.test.ts` files, main's two new live tests (no token), and the test files of the packages not named above.

## The conflict files

Six, as expected; main's lines first, ours last.

- `autobuild/FINDINGS.md`, `docs/DECISIONS.md`: both.
- `packages/config/src/feature-keys.ts`, `features.ts`: main's three `intake.*` keys, then our three `sites.*`, in the same order in both.
- `packages/api-contract/test/contract.test.ts`: the same order in the list; the title names both.
- `tools/test/count-baseline.json`: main's, with the entries of the 887 files run here put in by `count.mjs --write` and the script of merge 4. Now 147,470 tests, 86 skipped. It holds S08c's tests too, which were missing.

`contract:record` had nothing to record and `settings:docs` changed nothing.

`packages/site`, `packages/server/src/sites/door` and `packages/server/src/images` equal main. Under `tools/checks` the only difference to main is the line of merge 4 in `assistant-actions.mjs`, which S08c's reviewer has read.

## Lines of main that are gone (order 250)

Nine files were changed on both sides: the six above, `.env.example`, `autobuild/FABLE_OWED.md` and `docs/HUMAN_TODO.md`. Every other file main changed is main's byte for byte, every other file of ours is ours. No line is lost; these were replaced:
- `docs/HUMAN_TODO.md` (2): items 12.TWS1-1 and 12.TWS1-2, our own text with the domain's name, as in merge 4.
- `contract.test.ts` (1): the title, joined.
- Count baseline: four of main's test titles, which count or name our keys and tables. No test of main is lost.

Lines of ours that are gone are ones main rewrote: three of `.env.example`, two closed or changed findings, and the titles of three test files (`text.test.ts`, `memory.test.ts`, `door/counters.test.ts`).

## New rules, and how our code meets them

- **A test file that calls the cron route of the staff API** must be in the project `node-fresh` (`tools/test/vitest-projects.test.ts`). None of our site tests does; the test is green.
- **Limits stored as text** (0646): the release stops when a stored limit is no JSON object. Our migrations store none; the website limits staff set go through the same tables as all others.
- **Restore versions, export columns, assistant rules, job accounts:** nothing new in this main. The tests and checks that hold them are green with our tables and jobs.
- **`connectors/call.ts`** cleans secrets in another way. The website code does not use it.

## What the briefs say that is no longer true

Every path in the nine open briefs was looked up; the missing ones are what the steps themselves make, and three short forms in S12's reading list.

- **S08d to S13a:** `tools/db/prune-test-tenants.test.ts` stands in the list "red now and then and not yours". Main repaired it (f9a3b31dab): if it is red again, note the output as something new.
- **S08d:** nothing else.
- **S08b:** more secrets to refuse, all in `.env.example`: `INTAKE_GOOGLE_ACCESS_TOKEN`, `INTAKE_MICROSOFT_ACCESS_TOKEN`, `OAUTH_MICROSOFT_CLIENT_SECRET` (it was a comment before) and `INTAKE_PIPEDRIVE_TOKEN` (older, never named in the brief). `INTAKE_GOOGLE_SPREADSHEET` is no secret by its name, but has no business there either.
- **S09, S11a, S11b:** nothing else.
- **S10:** `minPassed` of `test:e2e` is still 217, so "217 to 218" stands. Main's new browser case is in `test:pwa`, not in that suite.
- **S12:** tenant migrations 3811 to 3814 are not in this main either, nor in 287ac68c80; `sites.core` stays off.
- **S13b:** `Deploy:` stays platform 4500 to 4502 and tenant 4502 to 4508; 0646 is main's.

## Independent review

None is owed for this merge by itself: no code of tenant isolation, sign-in or permissions was changed or joined by hand. A reviewer who wants to look takes the two key lists and the count baseline. The review of merge 4 was done by S08c's reviewer; the one isolation review of the whole track is still the chain session's to start.

Deviations: `erp_dev` was migrated in place, as said above.

Skipped: none.
