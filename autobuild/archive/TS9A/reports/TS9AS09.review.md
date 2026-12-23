# Review of TS9AS09: documents of track TS9A

I read the diff against the code (`packages/db/src/reporting.ts`, `tenant-db.ts`, `env.ts`,
`testing.ts`, `packages/server/src/procedures/csv.ts`, `packages/records/src/store/computed.ts`,
`tools/db/reporting.mjs`, `tools/dev/stack.mjs`) and the reports of the track. Names, commands, line
formats and defaults match the code, except for finding 1. All corrections are added lines in `docs/`; no code changed,
so there is no new test. No frozen contract file changed.

## Found and corrected

1. **Medium. `docs/ARCHITECTURE.md` said the whole proof of a copy is kept for the process.** Only the
   role check, the user and database name, and the cluster identifier are kept (`identityOf`).
   Whether a server that is not in recovery is the database itself is asked at every check of the
   state (`checkCopy`). As written, a reader would think a promotion goes unseen until a restart. Added
   what is kept, and that a promotion is refused within 10 s.
2. **Medium. `docs/RUNBOOK.md` left out that a refusal is kept too.** After an operator corrects the
   server under the same URL, `reason=error` stays until the process restarts. Added there and in
   ARCHITECTURE.
3. **Medium. `docs/BUILD_REPORT.md` did not mention `test:split` and `test:legacy`.** After the merge
   neither ran as a whole. Before it, `pnpm test:split` exited 1 on three cases of
   `packages/server/test/health/ready-route.test.ts` (`TS9AS07.md`). I ran that file alone under
   `ERP_TEST_ENV=split`: still 3 failed, 19 passed. Added under "Not verified".
4. **Low. `docs/BUILD_REPORT.md` cited `autobuild/UI_DEFERRED.md` for the export dialog, but that file
   has no TS9A row.** Added that the line is in `autobuild/reports/TS9AS03a.md`.
5. **Low. The Fable claim has no proof in the repository.** The brief asks for "done on Fable at high
   after the merge", but `TS9AMERGE.review.md` names no model and its commit `d2bd47b12` has the
   trailer "Claude Opus 5.6". Added to BUILD_REPORT that the claim comes from the brief.
   `autobuild/FABLE_OWED.md` keeps the brief's wording.
6. **Low. ARCHITECTURE did not say that `storeDeps` is optional** and that an export without it reads
   the database itself. Added.

## For the chain session

- Confirm which model ran TS9AMERGE. If it was not Fable, the five `TS9A` step rows of
  `autobuild/FABLE_OWED.md` (S01, S02, S03, S05, S07) are still owed.
- Add the TS9AS03 line to `autobuild/UI_DEFERRED.md` at closing.
- `ready-route.test.ts` fails 3 tests under split. The file and `packages/server/src/health` are the
  same as in main 4a3dfb7e. Not repaired: outside this step.
- `node tools/checks/report.mjs` still fails on `no row for suite kpi:ai`, a suite of another track.

## Checked and found right

- The commits in the `TS9A` rows of FABLE_OWED, against `git log`.
- The readings in BUILD_REPORT, against `TS9AS08a.md`, `docs/KPI_LOG.md` and `docs/acceptance/suites.json`.
- Both frozen files of the track are named, with their record lines in `docs/DECISIONS.md`.
- The HUMAN_TODO lines, against design section 8.
- Only added lines in `docs/`, against both the step's base and its build commit.
- Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Commands run

- `pnpm verify`, to its end after the last document edit, following `prune-test-tenants --all`:
  Verify: exit 0 in 1084 s (1535 test files passed, 26 skipped; 59311 tests passed, 48 skipped).
- The 15 checks of this step in `autobuild/plan.json`, after that run: each exit 0.
- `pnpm db:reporting status`: `no reporting copy is configured`. `pnpm db:replica status`: not running.

Not checked: anything on a hosted replica; none exists.
