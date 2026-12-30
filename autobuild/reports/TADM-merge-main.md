STATUS: DONE

Merge of `main` at `e7da8fba172510dc76c4a89ffe67cc4f6e331bce` (merge base `fccd63fb63`; 10,728 commits of main, 74 of this track). Built in lane 4 on a detached HEAD. Nothing was pushed, no branch was made.

- Merge commit: `dc420089ab`. Repairs: `058731a323`. Count baseline and K1: the commit after it. This report: the last commit.
- `origin/main` moved during the work, because another lane fetched it. It now stands at `b7b7de539b`, 188 commits further. Those 188 commits are **not** in this merge. See "Still to do".
- `git diff --name-status --diff-filter=D e7da8fba17` shows nothing: no file of main is lost.
- No frozen contract file changed, and no file below `tools/` but `tools/test/count-baseline.json`.

## Conflicts (44 files) and how each was resolved

- `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`: ours whole; main's were the run files of another track.
- `autobuild/FINDINGS.md`: both. `autobuild/kpi.json`: main's, then K1 measured anew.
- `docs/DECISIONS.md`, `docs/ARCHITECTURE.md`, `docs/THREAT_MODEL.md`: both, main's first. Our two paragraphs in ARCHITECTURE about money and about notes of staff were rewritten for main's mechanisms.
- `docs/RUNBOOK.md`: both for the alerts; for the deletion main's text with our sentences about `ads_money` worked in.
- `.dependency-cruiser.cjs`, `packages/server/package.json`, `packages/api-contract-admin/src/contract.ts`, `packages/db/src/{contract,platform-api,tenant-tables}.ts`, `packages/db/src/schema/{platform,tenant}.ts`, `packages/db/test/client-role.extras.json`: both.
- `packages/server-admin/src/{audit,tenant-access}.ts`, `procedures/index.ts`, `restore/outside.ts`: both.
- The isolation inputs, `world.ts`, `platform-api`, `client-functions` and `definer-functions` tests, `export-delete.test.ts`: both.
- `packages/api-contract-admin/test/contract.test.ts` and `packages/db/test/tenant-tables.test.ts`: both; the lists and counts hold both sides (78 tables of kind `keep`: main's 74 and our 4).
- `packages/records/test/rollup/store-answer.test.ts`: main's; it holds the same repair as ours in a newer form.
- `packages/server-admin/src/fleet/alert-rules.ts` and its tests: main's rules and our three (18 and 28 rules).
- `coverage.test.ts`, `gate.test.ts`, `logged.test.ts`: both.
- `lifecycle/delete.ts`, `lifecycle/alert-rules.ts`: main's structure, our question about money rebuilt in it (below).
- `lifecycle/export.ts`, `export-support.ts`: main's. Our list of columns left out is gone; its entry stands in main's `COLUMNS_LEFT_OUT`.
- `pnpm-lock.yaml`: main's, then `pnpm install` (three lines added).

## Silent breaks found and mended

1. **The interface `PlatformApi`** was closed too early by the automatic merge, so our functions stood in `DoorCount`. Typecheck found it.
2. **Deletion and money.** Main has its own waiting, for refunds. Ours now uses it: `progress.waitingFor` `ads_money` in place of `waitsFor`, and the question in the transaction that ends the tenant's writes. Money found there undoes the closing and takes the mark back.
3. **A deletion of staff opened every tenant's database.** Main's tests forbid that before the line. The first question is now asked only of a tenant with a place at a platform; at the line every tenant is asked.
4. **`deletion_due`** of main leaves out every deletion that waits. It now leaves out only those that wait for refunds, else nobody would be told of one that waits for money.
5. **The export** names every column now. The four tables have their lines. `ads_advertisers.confirmed_by` is left out too: it can be the id of a staff member.
6. **Check `knowledge-door`:** `managed/details.ts` read the website past the one door. It now uses `readKnowledge` with `advertisingReader`. Without `knowledge.core`, or with `ai.sends` off, the website is not known. A test was added.
7. **Check `url-can-parse`:** `managed/details.ts` uses `parseUrl`.
8. **`transport/accounts.ts`:** both sides had added a constant `NUMBER` with another meaning. Ours is now `COUNT`.
9. **The table of staff accesses** in ARCHITECTURE names our two in the form the test asks for.
10. **Test files that change process-wide things:** ten of ours start and end with fresh modules.
11. **`ads-lifecycle.test.ts`:** adapted to main's rules for an automatic deletion (key on, somebody to tell, times), its phase `documents` and both clocks. New cases: money that arrives after the mark (automatic and staff), and a tenant without a place.

Looked at and in order: migrations 4120 to 4126 only create functions and one view, so they replace nothing of main (`provision_tenant` is not touched). The track defines no job yet. The rule rows for the assistant are for the client API; ours are staff procedures.

## What the independent reviewer must look at

- **Deleting:** `packages/server-admin/src/lifecycle/delete.ts`: `adsMoney`, `adsMoneyOf`, `stoppedByMoney`, `endWritesUnless`, the case `objects`. A tenant whose closed accounts lost their place is asked only at the line, after its Stripe subscriptions were cancelled.
- **Money:** `deletion_due` and `deletion_stuck` in `lifecycle/alert-rules.ts`: is somebody told of every deletion that waits?
- **Restoring:** `ads_advertisers` is not in `VERSIONED`, `EMPTY_FORMS` or `HARMLESS_KEYS`, against point 3 of the task and the contract. It is of kind `keep`, a restore changes no row of it, and those lists are for restored tables. All tests of the restore pass.
- **Tenant isolation:** `transport/{accounts,managed,own,reach}.ts`, where main's rules for LinkedIn and ours were merged by git without a conflict; `packages/db/src/platform-api.ts`; `restore/outside.ts`.
- **Permissions:** `tenant-access.ts` (`advertising_read`, `advertising_write`) and the export columns.

## Commands and exit codes

All through `lane.sh run 4`, except as said under "Deviations". No vitest project was named.

| Command | Exit |
| --- | --- |
| `autobuild/steps/rebuild.sh` | 0 |
| `verify.mjs --only typecheck`, first run (item 1) | 1 |
| `verify.mjs --only typecheck`, after the repair | 0 |
| `phases.sh`, first run: typecheck 0, lint 0, check 1 (item 7) | 1 |
| `phases.sh`, second run: typecheck 0, check 0, lint 137 (the machine ran out of memory) | 1 |
| `verify.mjs --only lint`, alone | 0 |
| `packages/db/test`: 224 files, 5,351 tests | 0 |
| server-admin `export-delete`, `lifecycle`, `restore`, first run: 11 failed (items 3 and 11) | 1 |
| server-admin `advertising`, `fleet`, `tenant-access`, `gate`, `cron`, `trials`, `overrides`, `coverage.test.ts`, and both `api-contract*/test`: 1 of 1,340 failed (item 9) | 1 |
| `ads-lifecycle`, `delete`, `line`, `refunds`, `logged`: 1 of 271 failed (item 9, not yet mended when it started) | 1 |
| server-admin `export-delete`, `lifecycle`, `restore`, `tenant-access`, `cron`, after the repairs: 61 files, 896 tests | 0 |
| server `advertising`, `billing-stage`, `packages/permissions/test`, `packages/ads*`: 371 files, 49,370 tests | 0 |
| `packages/server/test/isolation`: 88 files, 4,819 tests | 0 |
| `tools/test`, `tools/checks/test`, `k1.test.ts`, records `owner` and `rollup`, server `knowledge`: 73 files, 2,319 tests | 0 |
| `tools/contract/record.mjs`: nothing to record | see below |
| `tools/checks/frozen.mjs --reviewed`: ok, 54 files | see below |
| `tools/checks/e2e-gate.mjs --reviewed`: ok | see below |
| K1 `--gate`: 0 leaks, 4,819 cases, 161 of 161 tables, 355 of 355 procedures, 79 of 79 jobs | 0 |
| K2 `--gate`: 24,545 of 24,545 cases | 0 |

The three commands marked "see below" ran in one script, which kept their output and not their exit codes. The verdicts are their own last lines.

## Not verified

- No full `pnpm verify`, as asked. Not run: the browser suites, `test:a11y`, the slow tests, and the tests of other packages and apps.
- `fleet`, `gate`, `advertising`, `trials` and `overrides` of server-admin ran before the last change of `delete.ts` and were not run again after it; that change touches the deletion only. The one failed test of that run passed later.
- After the last run of lint and check only `kpi.json`, `count-baseline.json` and this report changed.

## Deviations

- `pnpm install` (13 s) and a few small text scripts ran outside `lane.sh`, while another step's full verify had the machine. No database was touched. That run may have been slowed a little.
- `utcText` and `afterSql` are not used in our code: the record store does not export them. The one cursor of ours is over a platform table whose two columns are never empty.
- `neutral-words` does not exist in main at `e7da8fba17`; it came in the 188 later commits.
- The count baseline is main's with the files of the runs above written anew. That also adds test files main had not written in yet. Its form is byte for byte the one main uses.

## Still to do when the last small steps join

1. **Merge the newer main.** A trial merge with `b7b7de539b` (nothing written) has conflicts in ten files: FINDINGS, ARCHITECTURE, DECISIONS, the staff contract and its test, `platform-api.ts`, `tenant-tables.test.ts`, `audit.ts`, `procedures/index.ts` and the isolation input `platform-api.ts`. Look at the end of `PlatformApi` again (item 1).
2. **`neutral-words`** comes with it. By a text search of mine, not by the check, only `packages/server/src/advertising/managed/trades.json` of our files has refused words (garage, car, dealer, motorcycle).
3. The check `automations-registered` and the migrations 4400 to 4402 come with it too; the count of tables of kind `keep` may change again.
4. A step that adds a job names `account` in `defineJob` and says whether it is per deployment (`perDeployment`), as main's job for the manager credentials does; the checks `job-account` and `region-sweeps` look at it.
5. A step that adds a tenant table or column gives it a line in `export-columns.ts`; one that staff write for staff goes into `COLUMNS_LEFT_OUT`.
6. TADMS23b lets a deletion go on past settled money: it changes `adsMoney` and the texts in ARCHITECTURE and RUNBOOK.
7. After the last join: the count baseline, K1, and the full `pnpm verify`.
