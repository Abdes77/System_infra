# TS6B: merge of main 2efc83bb8f (pull request 351)

Prepared on branch `claude/final-build-ts6b-f`, parents 32a5665b9e and 2efc83bb8f (from main ebb138158a). Staged, not committed, not pushed. Joined by `git merge`, never by squash, rebase or cherry-pick.

What main brought: the audit's archive files (a month is dropped only after its files were found in the ops store), the restore rule (tenant migrations 3811 to 3815), track TBLK1 (hand-coded screens counted, a module catalogue), track TINB4 (leads in the inbox, tenant migrations 3630 to 3639 and 3734), chain F's repairs. No change of `.github` or of `tools/accept`.

## Conflicts

- **packages/db/src/archive-drop.ts.** Both. From this track: the runs of every database `ownerTargets` answers, an `error` line for one without a URL, the own id compared on the connection that drops, no driver's message for a sealed URL. From main: the look for the files before the drop, `unseen`, the numbered copies. `finishRun` takes the target and the look, so the look holds for a registry database as for `main`.
  The order is main's: the part is asked for, the files are looked for, the mark `dropping` is written, then the database's own id is compared and the part dropped. A sealed credential that leads to another database, where the part is missing, skips the look and is then refused by the id.
- **tools/db/parts.mjs.** Both: this track's `messageOf`, `failureOf` and list of targets; main's `lookInStore` and `io.look`. The two comments are one text.
- **docs/contracts/tenancy.md** merged by itself (main: 2.5; here: 1.4, 1.7, 5.5) and says what both say. `tools/contract-frozen.json` was made again by `pnpm contract:record`; it printed one merge line, which stands at the end of `docs/DECISIONS.md`. Such a line needs no clause and **no review file**. See "For the reviewer", 1.
- **docs/DECISIONS.md, docs/KPI_LOG.md, autobuild/FINDINGS.md, docs/BUILD_REPORT.md.** Every line and section of both sides, none twice; compared line by line against both parents. The record lines of main's two changed contracts are main's.
- **autobuild/kpi.json.** K1 and K2 are main's (19:49 UTC: 4981 cases, 26541 of 26541); K3, K4, K5 and K6 are this track's (18:59 UTC; main's are of 17:19 and 17:40 UTC). K7 is the same.
- **docs/acceptance/suites.json**, by `at`: `check:selftest` is main's (17:25 UTC). This track's, all later than main's: `test:e2e` (18:34, **fail**, stopped at 2,400 s; main's of 17:17 is a pass in 2,235.8 s), `kpi:k1` (18:47, **fail**, stopped at 240 s; main's of 17:29 is a pass in 236.8 s), `test:a11y`, `kpi:k2` to `kpi:k7`, `frozen:reviewed`, `e2e-gate:reviewed`, and the entries only this track measured. `tools/checks/report.mjs` and `findings.mjs --report` exit 0.

`autobuild/archive` and `autobuild/ab.mjs` equal main's. This track's steps, `ts6b-checks.mjs`, `plan.json`, `state.json` and older reports are as at 32a5665b9e. The lifecycle tests `delete-all.slow`, `stack.slow`, `delete-support.ts` and all of `e2e` equal main's; no helper stands twice. `tools/accept/suites.json` is main's list with this track's six limits; main changed none; the sums stay 12,554 s and 15,809 s.

Findings: main holds no `TS6B-F` id. Main's TBLK1-F5 is this track's TS6B-F31 (both say repaired). TS6B-F20, repaired here already, is repaired on main too (f3589afb72). Main touched files that F19, F22 and F30 name, but none of these three is repaired by it.

## Meeting places without a conflict

- **`lifecycle/archive.ts`**: this track changed which databases get runs (those in use, the registry's too); main changed how a run is copied and looked at. Independent. The look asks the platform database and the store, never the tenant database.
- **`lifecycle/alert-rules.ts`**: `archive_refused` knows main's two new codes and reads the runs of every database.
- **`packages/db/src/index.ts`**, `api-contract-admin/src/contract.ts`, `package.json`, `client-role.extras.json`, `isolation-inputs/types.ts`, the two catalogs of `packages/i18n`: separate entries, all there.
- **A database that does not answer in time is a 503 now** (main, `isDbUnavailable`), outside a started transaction. The region guard's questions to the registry (`NoAnswerError` after 35 s) answer so too; before, a 500. The role check reads the error's class and still refuses.
- **`docs/RUNBOOK.md`, `HOWTO.md`, `HUMAN_TODO.md`**: the daily `pnpm db:parts` needs both the ops store's settings (main) and `DATABASE_SECRET_KEYS` (TS6B-6); both are said.

## Main's new code and the registry

Looked for in the 49,301 added lines (JSON files left out) under `packages`, `apps`, `tools`, `e2e` and `.github`: new connections, `tenantUrls`, `loadDbEnv(`, `platform.databases`, `openQueue`, `jobsQueueOf`, `DATABASE_SECRET_KEYS`, `getTenantDb`, `openTenantPool`, `authDb`.

- One new connection: `withReportingConnection` (`packages/db/src/tenant-db.ts`), to a reporting copy. A copy is named by the environment alone, for any database; `reportingStatement` asks the region guard first. No list, nothing skipped.
- No new list of databases, no new use of the queue's login, no new read of the key ring.
- **Archive files**: work for a database only the registry knows; shown from the hourly part to the drop by the new test below.
- **Restore rule**: functions in each tenant database. Their migrations reach a registry database through `pnpm db:migrate --all` (`migrationTargets`), and the calls go through `getTenantDb` and `commitChange`. By reading, and by `like-main.slow.test.ts` (a created database has the same schema); no restore of such a tenant was run.

Nothing had to be repaired in product code.

## Repairs beyond the conflicts

- **packages/db/test/migrate/owner-lists.slow.test.ts.** Its runs have no files, so its calls hand in a look that finds them, as main's own tests do. The case F13 expected the mark `dropping` after a failed connection. Main asks the database for the part first, so no mark is left then: the case says so, and plants the mark itself, as a run leaves it that ended after the drop; the rest is unchanged. New case: without a look, and with a missing file, the month of the registry database stays with its rows.
- **packages/server-admin/test/lifecycle/archive-registry.test.ts (new).** A tenant on a database with sealed credentials only: queued, copied, its file lost, refused with every row there, copied again under its number, dropped.
  With the look left out for sealed targets, 3 of the 20 cases of these two files are red; put back, all are green.
- **packages/db/test/hosts/remove.slow.test.ts** (found by the coordinator; the open failure of TS6BmergeMainebb13.md). The case made its second row with `.replace('-05', '-06')`, which also changed a random tenant id that holds `-05`, so a third tenant stood there. The product counted rightly. The day is a parameter now. Repeated by the coordinator: 3 of 232 red before, each with such an id; 1,200 of 1,200 green after, 26 lines with such an id. Nothing else in that file was changed.
- **packages/server-admin/test/lifecycle/archive.slow.test.ts** (main's fault, a test only). Red in the first slow run, at 21:41 UTC on 31 December: 2 of 5 cases. Its ticks run an hour ahead each, so the third one stood in January and queued November 2025, which the drop, by the database's clock, refused as `too_recent`. So it is red in the last hours of any month. The ticks' clock now stays in the month; no expectation was changed. Main's version of the file, put back in this tree at 21:45 UTC, was red with the same 2 cases; the repaired one was green a minute earlier. In production both sides use the real time, and both rules name the same months. The new `archive-registry.test.ts` keeps to the same rule.

## Runs

`NEON_API_KEY` unset, one run at a time, after the other test run on this machine had ended.

| Run | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | exit 0 |
| `pnpm test`: packages/db, packages/jobs, tools | exit 0, 535 files, 11,521 passed, 4 skipped, 456 s |
| `pnpm test`: packages/server-admin, packages/api-contract*, packages/i18n, apps/admin | exit 0, 321 files, 5,939 passed, 4 skipped, 594 s |
| `pnpm test`: packages/server/test isolation, regions, health, advertising/funds | exit 0, 145 files, 6,827 passed, 474 s |
| slow: lifecycle stack, delete-all, archive; packages/db archive-drop, purge-all, dated, dated-parts, logs-switch; fleet registry-rows | first exit 1 (2 of 109 red, repaired above); again, with archive-registry: exit 0, 17 files, 110 passed, 74 s |
| the acceptance files | exit 0, 25 files, 462 passed, none skipped, 116 s |
| `pnpm typecheck`, `pnpm lint`, `pnpm check`, after the last change of code and tests | exit 0 each; typecheck 65 of 65 |

The first `pnpm check` was red: the new test named a tenant database's variable itself (`db-access`). It asks `loadDbEnv` now. The restore rule has no slow test in packages/db; its tests (`packages/db/test/restore`, `packages/server-admin/test/restore`) are in the first two runs. The two large runs were made before the last change of `archive.slow.test.ts` and `archive-registry.test.ts`; both files ran after it.

## For the reviewer

1. `frozen.mjs --reviewed` exits 1 until the merge is committed ("no merge commit holds …"), because it looks for the merge in git. On a trial merge commit of this tree, in a scratch clone, it exits 0: 54 files. Run it once after the commit.
2. `finishRun` in `archive-drop.ts`: can a month of a registry database go without the look? Only when no tenant is expected or the part is not there; then the drop itself refuses a part that is there with rows.
3. The changed expectation of F13 (above).
4. The two failed entries of `docs/acceptance/suites.json` are the newer ones by date, as ordered; main's older passes are gone from that file.

## Not verified

- No full `pnpm verify`, no browser suite, no acceptance or KPI run, no split mode; nothing against real Neon, Vercel or S3.
- K1 to K7 and the suites' readings are older than this tree; `ts6b-checks.mjs suites` and `floor` were not run.
- A restore of a tenant on a registry-only database (above).
