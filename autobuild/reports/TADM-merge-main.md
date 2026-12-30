STATUS: DONE

`main` is merged into this track at `5656e4d24aca2e9c3df57677521455c9310e188b` (`origin/main` at the end of the work), in three merge commits in lane 4, on a detached HEAD. Nothing was pushed, no branch was made.

| Commit | What |
| --- | --- |
| `dc420089ab` | first merge: `e7da8fba17` (merge base `fccd63fb63`) |
| `058731a323`, `ad2a10864e`, `c41ff012d3` | its repairs, count baseline and K1, first report |
| `5c14e9269f` | second merge: `b7b7de539b`. It was not checked alone: its lockfile lacks one line of ours, which the next merge has |
| `835a19de86` | third merge: `5656e4d24a` |
| `8417f92784` | point 4a: an automatic deletion asks every tenant about money before Stripe is asked |
| `d08db48530` | the guard of staff accesses names the changed line |
| `63e814b37a` | count baseline and K1 |
| the last commit | this report |

- `git diff --name-status --diff-filter=D 5656e4d24a` shows nothing: no file of main is lost.
- Below `tools/` only `tools/checks/neutral-words-allow.json` (one entry) and `tools/test/count-baseline.json` differ from main. No frozen contract file differs from main.

## The run files (the trap of TUI08's archive)

Git did take TUI08's archived `plan.json`, `state.json`, `SPEC.md` and `PLAN_REVIEW.md` for a rename. It wrote ours into `autobuild/archive/TUI08/` and removed them from `autobuild/`. Mended before the merge commit. Checked at the end, each with `git diff`:

- `origin/main` against HEAD, `autobuild/archive/TUI08` and the whole of `autobuild/archive`: nothing.
- Our four files against `4a74ed7da6`: nothing.
- `autobuild/steps` and `autobuild/reports` against main: only our own files were added. Against `4a74ed7da6` our own are unchanged; this report is new.
- `autobuild/FABLE_OWED.md` against main: nothing. This track has no line of its own there.

## Second and third merge: conflicts

Second, eleven files (the ten named, and `count-baseline.json`):

- FINDINGS, ARCHITECTURE, DECISIONS: both, main's first.
- Staff contract and its test, `platform-api.ts`, `audit.ts`, `procedures/index.ts`, the isolation input `platform-api.ts`: both.
- `tenant-tables.test.ts`: both; the count is that of both sides.
- `count-baseline.json`: main's, then made anew.

Third, four files: FINDINGS, ARCHITECTURE, DECISIONS (both) and `tenant-tables.test.ts` (80 tables of kind `keep`: main's 76 and our 4). `pnpm-lock.yaml` and `kpi.json` are main's; `pnpm install` added the three lines of `@erp/ads` to the lockfile again.

Looked at for silent breaks: every file that both sides changed, by a script that looks for lines of either side that are gone and for names declared twice, and by reading. `PlatformApi` is whole. Main's new lists (automations, experiments, isolation inputs, export columns, restore outside, job accounts) want no row for us: the track defines no job, no schedule and asks no model. Migrations 4400 to 4402 and 2001 do not touch what 4120 to 4126 make.

**`neutral-words`:** it refused only `managed/trades.json` (car 5, garage 4, dealer 2, motorcycle 1). It has an exception. The check's own text allows places that "stood there already and are right", and `docs/HOWTO.md` names the content of a list; the finder's catalogue of trades has the same. The file is older than the check. Other words would change what a customer can choose and which trades wait for staff. No text was changed.

## Point 4a: a tenant whose closed accounts lost their place

**Can money be lost? No.** Every tenant is asked in the transaction that ends its writes, before anything is removed. Money found there undoes the closing.

**Can the deletion hang untold? No.** An automatic one waits a day at a time and `deletion_due` stays open for it, its day moving on. One of staff ends `failed` `ads_money`, and `lifecycle_failed` says so with that code.

**What was wrong and is changed:** the subscriptions were cancelled at Stripe before that money was found, although such a tenant may still be opened again. An automatic deletion now asks every tenant's database in `check`, before Stripe. That database has just answered the question about posted documents, so nothing new is opened.

**What stays:** a deletion of staff for a tenant without a place still finds the money at the line, after its subscriptions were cancelled. Main lets the tenant's database be away when staff start a deletion, and its tests hold that. The RUNBOOK says that such a workspace needs a new subscription when it is opened again.

**Weak point:** `deletion_due` is an alert of the kind `info` and does not name the reason. The RUNBOOK says that a day that keeps moving means waiting for money.

Tests in `ads-lifecycle.test.ts`:

- automatic, no place, money: waits in `check`, no file written, alert open, ends once the money is gone;
- staff, no place, money: `failed` twice, alert each time, no row removed, ends once the money is gone;
- money that arrives late: seven looks at the line (more than an operation has attempts), no failure, the kept files not written again.

## Point 4b: `utcText` and `afterSql`

They are private to the record store and serve cursors over records; our only cursor is over a platform table whose two columns are never empty, and our only table with a save counter (`ads_advertisers`) is of kind `keep`, so no restore rewinds it.

## What the independent reviewer must look at

- **Deleting:** `packages/server-admin/src/lifecycle/delete.ts`: `adsMoney`, `adsMoneyOf` (changed since the first report), `stoppedByMoney`, `endWritesUnless`, the case `objects`.
- **Staff accesses:** `packages/server-admin/test/tenant-access/logged.test.ts`: the exempt entry for `adsMoneyOf` names the new line. Its reason is unchanged.
- **Money:** `deletion_due` and `deletion_stuck` in `lifecycle/alert-rules.ts`, with the weak point above.
- **Restoring:** `ads_advertisers` is not in `VERSIONED`, `EMPTY_FORMS` or `HARMLESS_KEYS`, against point 3 of the task and the contract. It is of kind `keep`, and those lists are for restored tables.
- **Tenant isolation:** `transport/{accounts,managed,own,reach}.ts`, where main's rules for LinkedIn and ours were merged by git without a conflict; `packages/db/src/platform-api.ts`; the isolation input `platform-api.ts`; `restore/outside.ts`.
- **Permissions:** `tenant-access.ts` (`advertising_read`, `advertising_write`), `audit.ts` (read-only and redacted lists) and the export columns.
- **The exception** in `tools/checks/neutral-words-allow.json`.

## Commands and exit codes on the last state

All through `lane.sh run 4`, except the installation. No vitest project was named.

| Command | Exit |
| --- | --- |
| `pnpm install --frozen-lockfile` with main's lockfile (three lines missing) | 1 |
| `pnpm install --no-frozen-lockfile` | 0 |
| `autobuild/steps/rebuild.sh` | 0 |
| `phases.sh`, first run, before the installation: new packages not linked | 1 |
| `ads-lifecycle`, `line`, `refunds`, `delete`, before the installation: could not load | 1 |
| `phases.sh`: typecheck 0, lint 0, check 0 | 0 |
| `ads-lifecycle`, `line`, `refunds`, `delete`: 170 tests | 0 |
| `packages/db/test`, `packages/api-contract/test`, `packages/api-contract-admin/test`, `packages/permissions/test`: 295 files, 27,386 tests | 0 |
| server-admin `export-delete`, `lifecycle`, `restore`, `tenant-access`, `cron`, `advertising`, `fleet`, `gate`, `trials`, `overrides`, `automations`, `coverage.test.ts`, `payments-cancel.test.ts`: 2 of 1,576 failed (below) | 1 |
| server-admin `tenant-access` and `trials/lock-order.test.ts`, after the repair: 117 tests | 0 |
| `packages/server/test/{advertising,isolation,billing-stage}`: 157 files, 9,837 tests | 0 |
| `tools/test`, `tools/checks/test`, `tools/kpi/test/k1.test.ts`: 36 files, 973 tests | 0 |
| `packages/ads-wire-tiktok/test`, `packages/server/test/{knowledge,jobs,automations}`: 81 files, 3,997 tests | 0 |
| `node tools/contract/record.mjs`: nothing to record | 0 |
| `node tools/checks/frozen.mjs --reviewed`: 54 files | 0 |
| `node tools/checks/e2e-gate.mjs --reviewed` | 0 |
| K1 `--gate`: 0 leaks, 4,936 cases, 163 of 163 tables, 360 of 360 procedures, 80 of 80 jobs | 0 |
| K2 `--gate`: 26,275 of 26,275 cases | 0 |
| `phases.sh` once more, on the final code with the new `kpi.json` and `count-baseline.json`: 0, 0, 0 | 0 |

The two failures:

1. `logged.test.ts`, the source guard: ours. The changed line of `delete.ts` had to be named; repaired.
2. `trials/lock-order.test.ts`, "an index another file builds concurrently ...": over its 5 s, once. `packages/db/test` ran beside it on the same database, and the case waits for every open transaction. The file passed in the next run. It is main's and unchanged; that the other run was the cause is likely, not proven.

## Not verified

- No full `pnpm verify`, as asked. Not run: the browser suites, `test:a11y`, the slow tests, and the tests of other packages and apps.
- The other server-admin folders were not run again after `logged.test.ts` was repaired; only that test changed.
- Stripe being left alone for an automatic deletion is proven by the phase it stops in, which is before the cancelling, not by a count of calls in a test of ours.
- `count.mjs --compare` was not passed: it wants the reports of the whole suite, and refused the two reports that hold the same file.

## Deviations

- The second merge was committed before its typecheck, because another step had the machine and a newer main was named meanwhile. All checks ran on the third.
- `pnpm install` cannot reach the registry inside the lane. It ran through `lane.sh main`, under the same lock. Small text scripts in Python ran outside `lane.sh`.
- The count baseline is main's with the files of the runs above written anew. That also brings in test files that main had not written in yet, and new names of cases that main itself had changed.
- `autobuild/plan.json` and the other three are this track's, unchanged.

## Still to do when the last small steps join

1. A step that adds a job names `account` in `defineJob` and says whether it is per deployment; a schedule also needs a line in `packages/server/src/automations/exceptions.json` (check `automations-registered`), and so does a file that asks a model.
2. A step that adds a tenant table or column gives it a line in `export-columns.ts`; one that staff write for staff goes into `COLUMNS_LEFT_OUT`. The count of kind `keep` in `tenant-tables.test.ts` changes with it.
3. TADMS23b lets a deletion go on past settled money: it changes `adsMoney` and the texts in ARCHITECTURE and RUNBOOK.
4. After the last join: the count baseline, K1, and the full `pnpm verify`.

## First merge (e7da8fba17): the 44 conflicts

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

## First merge: silent breaks found and mended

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

(Item 3 changed since: an automatic deletion asks every tenant again, see "Point 4a".)

Looked at and in order: migrations 4120 to 4126 only create functions and one view, so they replace nothing of main (`provision_tenant` is not touched). The track defines no job yet. The rule rows for the assistant are for the client API; ours are staff procedures.

## Commands of the first merge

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

The three commands marked "see below" kept no exit codes then; they were run again, see the table above.
