STATUS: DONE

Third merge of main into `claude/final-build-tws3`: `1b0df99c2d` (keeper-81 on main), our side `6718e46b89`, base `95b113c9f6`. Everything is resolved and staged; nothing was committed.

## Conflicts

| File | Main wanted | We wanted | Now |
| --- | --- | --- | --- |
| `autobuild/FINDINGS.md` | F-KEEPER79-1, F-KEEPER80-1 | TWS3-F1 | both; F-KEEPER55-1 in main's newer wording |
| `autobuild/kpi.json` | KWS9 (not measured), K4, K5, K6, TOF3-KOF4 to KOF6 | KWS9 (our older reading), KWS11, KWS12, K1, KWS1, KWS2 | KWS9 is main's whole; KWS11 and KWS12 (not met) as they were; K1, KWS1 and KWS2 are ours, main has not changed them since the base; the rest is main's. Compared key by key with both sides |
| `docs/DECISIONS.md` | its lines | ours | both, main's first, then the new merge line; one older line of ours changed, see below |
| `docs/KPI_LOG.md` | its rows | ours | all rows of both, by the time of the commit that wrote each; main's rows keep their own order. Our row of KWS12 moved behind four of KWS11 that are older |
| `packages/server/test/sites/door/drivers.ts` | imports of `REPORTS_PER_HOUR` and `platformSql` (`removeSiteNames` is no longer used) | the imports of the three consent drivers | both; the rest of the file joined by itself |
| `tools/contract-frozen.json` | its hash of `tenancy.md` | ours | written by `pnpm contract:record` |

Both sides changed 23 files. By script, in 13 of them our change against main is line for line our change against the base, and the reverse. Another four are the conflicts that hold both sides' lines or a choice between them (`kpi.json`, `DECISIONS.md`, `KPI_LOG.md`, `drivers.ts`), and `contract-frozen.json` is generated. The last five (`autobuild/CHAIN.md`, `autobuild/COORDINATION.md`, `upgrade-support.ts`, `offer-versions.slow.test.ts`, `plan-prices-migrate.slow.test.ts`) are now the same as main's. Every file that one side alone changed is that side's. No line of either side is missing in the three shared documents, apart from the older wording of F-KEEPER55-1.

## What had to change without a conflict

- **The record line of merge 2** in `docs/DECISIONS.md` (`802bc451...`). It named `21d3deaa...` as a parent; main's own merge line of `a6ba5ba1...` names it too, and the check lets a hash be a parent once. Ours is a change line now, with clauses 2.5 and 5.1, the reason, and the review that read that text, `autobuild/reports/TWS3merge2.review.md`. Merge 2 did the same with the line of merge 1. No rule of the check was touched.
- The new line at the end: `778faee9...`, merge of `b7c0bf3c...` and `a6ba5ba1...`.

## Looked at and left as it is

- `docs/contracts/tenancy.md`: clause 5.1 with `insertBeacon` and the three named functions, and clause 2.5, stand; every change of main is there (compared by script).
- `gate.test.ts` and `procedures/sites.test.ts` are main's; we had not changed them.
- KWS9 part (d): main gives each way a site of its own and refuses a run whose cases are more than a site may have. Our three rules allow 24,000 an hour at a site and have no limit of their own behind the door, so their drivers need no `perHour`. Tried for real, see below. `kws11-plan.ts` takes only `randomOf` from KWS9, which main did not change; KWS12 takes nothing.
- `packages/server/src/jobs/index.ts`: main adds the event job `billing.price-notice`, no schedule; our jobs and their `among` are unchanged and the counts of schedules hold.
- `tenant 6192_no_jit` switches off the compiling of statements for the database. Nothing of ours sets or reads `jit`, and the restore rule does not depend on it.
- `autobuild/steps`: the files of TOF1 stay out, those of TWS3 stay; `plan.json`, `state.json` and `SPEC.md` are untouched.

## The migration

None new. Main holds neither 3817 nor 4588 and no newer body of `tenant_fn.rule_of_restore`, so 3818 stands unchanged.

## What was run

- No conflict marker, no unmerged path, `git diff --check` clean. Against main, `git diff --cached --check` names blanks at line ends; the ones looked at are in our briefs under `autobuild/steps`.
- `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate` (18 files applied): pass.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- The tests of both briefs, with `person-tables`, `next-offer`, `no-jit` and `procedures/sites`: 276 files passed and 1 skipped, 8,503 tests passed and 3 skipped. This merge skips nothing; which three they are was not looked up.
- `background`, `isolation/jobs`, `isolation/platform-api`, `isolation/client-functions`, `isolation/sites-door`, `site-visits-tables`, `offers`, `client-role`, `packages/server-admin/test/gate`: 41 files, 1,769 tests passed.
- `tenant_present_offer` (F-17): `isolation/platform-api`, `isolation/client-functions` and `next-offer` passed in that run and twice more.
- `node tools/kpi/sites.mjs --only KWS9 --parts d`, a trial that records nothing: passed, 0 of 15,000 done twice, 0 lost, at all six endpoints, 219 s.

Red: `node tools/checks/frozen.mjs --reviewed`, and only because the merge is not committed. It names four merge lines without a merge commit (three of main's and the new one) and no missing review.

Not run: `pnpm verify`, the browser suites, the slow tests (`*.slow.test.ts`), any KPI measurement that counts.

Deviations: none.

Skipped: nothing.

## For the chain session:

- Run `node tools/checks/frozen.mjs --reviewed` again after the commit; it should be green then.
- The review of this merge has to look at the changed record line of merge 2.
- A whole KWS9 took main 4,536 s of its 4,800 with three endpoints in part (d). With ours there are six. Part (d) alone took 219 s here, database included, so the whole run should still fit, but with little to spare.
- KWS9 in `autobuild/kpi.json` is main's reading, which was taken without our three endpoints.
