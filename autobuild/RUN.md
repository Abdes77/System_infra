# Track TAS5: where the run stands (25 December 2026, 08:05 UTC, chain F)

Chain F builds this track on `claude/final-build-tas5-f`. 13 of 29 steps are done and reviewed (S11m and S11r with them).
Main b0f3c081f is merged (e87bddf13, `autobuild/reports/merge-main-b0f3c081f.md`; its independent review is the `.review.md` beside it). Next: TAS5S12r.

- Order of the rest: S12r, S21, S22, S23, S26, S24, S27, S13r, S18, S19, S28, S20, S25, S14r (independent review), S16r, S17r.
- The plan change of 25 December (S26 to S28) was reviewed three times by an agent that did not write it: `autobuild/PLAN_REVIEW.md`.
- For TAS5S14r to judge (low, from the review of the merge of b0f3c081f): `noteOpening` swallows every error, so a link opened while a restore swaps rows
  answers without an audit row, and only after the write's time limit.
- Findings outside the steps: F-TAS5-1 to F-TAS5-13 in `autobuild/FINDINGS.md`.
- Check-in: `trig_01K5ouqBah5roK3tsKCYxYvF`, minute 6.

New container: `git fetch --unshallow origin`, `pg_ctlcluster 16 main start`, `pnpm install`, `pnpm db:setup`, then `pnpm db:migrate` and `pnpm db:migrate --target test`
(setup first), then `node autobuild/ab.mjs start` (`takeover` in a new session).

Traps: K1 took 226 to 310 s by the clock against its 240 s, with 0 leaks. `packages/server/test/background/lifecycle-sweep.test.ts` missed its 10 s once beside other tests, green alone. `packages/db/test/migrate/migrate.test.ts` can miss its 5 s beside other database tests.
A red verify only in a test that compares ids or their times, green alone: known cause (order 591), run once more.
`assistant.share` stays off. TUI01 rebuilds the sign-in page and the shell: it keeps `/login`'s search member `shared` and adds the menu entry `/settings/shared`.
