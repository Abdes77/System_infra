# Review of TAB2S07a and TAB2S07b

## Found and changed

1. **Medium: a slow kind in a tenant was taken for one that fails** (`packages/server/src/experiments/figures.ts`).
   A slice may start with 2 of the 10 seconds left and is cut off after them. A kind that needs four seconds per slice
   was therefore cut off at its third slice, marked as failed and reported, and the job did not run again: about 1,000
   units an hour. A kind that needs six seconds beside another that needs five could be cut off every hour, for as
   long as the other one had work. Now no answer after other units of the run were measured is no failure, unless the
   test failed before: the job runs again and the kind gets more time. A kind that hangs is still found out, by the
   first run that measures nothing before it, and then ends the job. `tickTenantTest` no longer reports such a cut
   slice after its first one. Three tests.
2. **Medium: the same on the platform, and the verdicts found no time** (`packages/server-admin/src/experiments/figures.ts`).
   A slice cut off at the end of a tick put its test to rest for five minutes, reported it, and left the verdicts of
   that tick nothing. `due-units` now begins no slice with less time left than the longest slice of the same tick
   took. One test.
3. **Low: a run cut off by the runner blamed the test it was at.** The refused commit was reported and the test was
   marked as failed, for up to a day. After the end of `ctx.signal` nothing is marked or reported any more. One test.

`docs/ARCHITECTURE.md` and `docs/DECISIONS.md` (two lines) say the same. No frozen contract file was changed by the
step or by this review. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Checked, no change needed

- Verdict pass and `seen`: a tick killed between the verdict and the cursor works at most 25 tests out again and keeps
  nothing twice; a test that starts, ends or gets a stage during a pass is seen in it or in the next; two processes are
  held apart by the lease, and by the lock on the test's row.
- Kinds that throw, answer null for everything, or have a goal that cannot be measured: none keeps the job running
  without progress. Another tenant's test is `not_found`.
- `whole-path.test.ts`: the count is made from the planted results and shares no code with the engine. The refused
  units are planted as results of `a` in rows of `b` (F6, F11); no limit refuses them for real, that is TAB3's.
- The alert opens above 2 %, not at 2 %, and resolves. The tenant's report holds no tenant, test, name or figure.

## Known limits that stay

- The platform's five minutes do not always hold. A kind that takes nearly the whole budget for one slice, or many
  tests that hang at once, leave the verdicts little or no time in a tick, until the backlog is done.
- Which tenant tests failed is remembered in the process only. In a process that starts anew for every run, one kind
  that never answers could use the 10 seconds each time.

## Commands run after the changes

- The `named` commands of both briefs: 38, 2 and 27 tests passed, every asked name among them.
- `pnpm test packages/server/test/isolation/jobs.test.ts`: 53 passed.
- `pnpm test packages/server-admin/test/experiments packages/server/test/experiments packages/server-admin/test/fleet`:
  884 passed. `pnpm test:split packages/server/test/experiments`: 353 passed.
- After these only one code comment and a line break in `docs/ARCHITECTURE.md` changed; then the three phases
  (typecheck, lint, check) exited 0 and `tenant-figures-tick.test.ts` passed again (25). The types of the two changed
  test files were checked with a temporary tsconfig, which is removed.
- The full `pnpm verify` was not run: TAB2-common.md leaves it to the next step's run.
