# TS9BS08 · Review

## Found and changed

1. **Two slow comparisons could keep a tenant's other rollups from ever being recorded as checked** (medium; only
   for tenants with very large totals). In `totals.check` a comparison that fails gives the others a new slice, and
   what was found is stored at the end of the run. A statement may take 10 s and the runner cuts a run at 20 s. So with two
   rollups that each run into the statement limit, the run was cut before it stored anything, and every retry began with the
   same two. The builder's report says that the others do not stay unchecked; with two slow ones that was wrong.
   Changed in `packages/server/src/jobs/totals-check.ts`: a failure later than a slice (4 s) into the run ends the
   comparing, the run stores what it found and then fails; a retry begins one rollup further on. New test in
   `packages/server/test/background/totals-check.test.ts`: "a comparison that fails slowly ends the run, which stores what
   it found; the retry begins with the next rollup". It uses comparisons that error and a threshold of 0, not
   statements that really take 10 s. One line in `docs/DECISIONS.md`.

## Seen, not changed

- `totals.sync` works on the rollup waiting longest first. An error that is no data error (for example "would count
  records they never held", after damage to a stored row) fails the run, and the next run begins with the same rollup. Until
  `totals.check` replaces it, at most about a day later, the tenant's other rollups are not kept up to date and their totals are
  computed live: right, but slow. The brief asks for `failed` on data errors only. For TS9BS16 to weigh.
- `docs/ARCHITECTURE.md`, "Continuations", still says `n + 1` only. The brief puts the text about `loop` in the code comment;
  the document belongs to TS9BS19.

## Checked, without a finding

- The runner: `loop` alternates 1 and 2, other jobs keep `n + 1`, a busy tenant's retry keeps its old numbering, two loops merge.
- Upkeep: the pass is read before its first row, the lock is taken and the rollups read again in every change, positions of a
  change that rolled back are not kept, the run goes on past a transaction larger than a slice, no loop without a pause when nothing is left.
- The key taken away: rollups switched off, members and rows deleted, another tenant untouched.
- Log lines, audit details and events hold ids, counts and error codes only.
- The tests prove the sentence beside their tag; the isolation entries give A, B and C the same type id and compare B and C before and after.
- No frozen contract file changed, no file copied from elsewhere, no new dependency.

## Commands, after the change

- `node autobuild/steps/ts9b-checks.mjs cases s08`: ok.
- `pnpm test packages/jobs packages/server/test/isolation/jobs.test.ts packages/server/test/background packages/records/test/rollup`:
  49 files passed, 1 skipped; 959 tests passed, 3 skipped.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok.
- Not run: the full `pnpm verify`. `autobuild/steps/TS9B-common.md`, "Reviewers", asks for the commands above instead. The builder's
  full run was before this change.
