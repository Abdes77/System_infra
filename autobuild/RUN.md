# Track TAS5: where the run stands (25 December 2026, 02:40 UTC, chain F)

Chain F builds this track on `claude/final-build-tas5-f`. Main b069e2035 is merged and reviewed. 11 of 25 steps are done.

- **Open: TAS5S11r**, built, not gated, not reviewed. Its work is in the working tree and, for a new container, in
  `autobuild/wip/TAS5S11r.patch` (`git apply`). Full verify of attempt 1: exit 0. Attempt 2 (without the register entries below): one test red.
- **Why the gate refused it twice.** The merge of main brought the register `packages/records/test/owner/callers.test.ts`, which must name every
  file with `owner_id`; this track's migration 4640 and `share/store.ts` were missing. The builder added them to a protected file (refused, rightly);
  attempt 2 undid that, but the gate had taken the edited file as its starting point and counted the undoing as a change.
  The way inside the gate: the file is as committed, the step was issued anew after `takeover`, and the earlier work was applied again. Without the register
  entries S11r can only report BLOCKED; then its gate opens the rescue and `autobuild/wip/plan-draft-2/install-1` (COMMANDS.md) brings the reviewed step
  TAS5S11m, which owns the register. `autobuild/reports/merge-main-b069e2035-register.review.md` judged that change (PASS on the code); it is NOT made yet.
- **After S11r is done** and no step is open: install `autobuild/wip/plan-draft-2/install-2`, form `with-S11m` (its COMMANDS.md; the paths there
  name the old scratchpad, use this folder). It adds TAS5S26 and TAS5S27 and corrects briefs; reviewed (`plan-review-2.md`), all findings applied.
  Delete `autobuild/wip/` when both are used.
- Check-in: `trig_01K5ouqBah5roK3tsKCYxYvF`, minute 6.

New container: `git fetch --unshallow origin`, `pg_ctlcluster 16 main start`, `pnpm install`, `pnpm db:setup`, then `pnpm db:migrate` and `pnpm db:migrate --target test`
(setup first), then `node autobuild/ab.mjs start` (`takeover` in a new session).

Traps: K1 takes about 310 s by the clock, over its 240 s, with 0 leaks. `packages/db/test/migrate/migrate.test.ts` can miss its 5 s beside other database tests.
A red verify only in a test that compares ids or their times, green alone: known cause (order 591), run once more.
`assistant.share` stays off. TUI01 rebuilds the sign-in page and the shell: it keeps `/login`'s search member `shared` and adds the menu entry `/settings/shared`.
