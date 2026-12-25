# Track TAS5: where the run stands (25 December 2026, 21:10 UTC, chain F)

Chain F builds this track on `claude/final-build-tas5-f`. 19 of 29 steps are done and reviewed (S24 is the last).
Main b0f3c081f is merged (e87bddf13, `autobuild/reports/merge-main-b0f3c081f.md`; its independent review is the `.review.md` beside it). Next: the merge of main c235e15c79 (or newer; asked for by the chain session: TAS8 and T15D are in it), then TAS5S27.

**The run is paused for this merge.** No step is open. Order: merge by an agent, own commit, report `autobuild/reports/merge-main-<commit>.md`; rule rows of the assistant for `screens.share` and `screens.sharedRevoke` (`always`), `screens.sharedList` and `screens.sharedGet` (`read`), `docs/HOWTO.md`; independent review (Opus); one full `pnpm verify`; briefs of the open steps checked against the new main; then `node autobuild/ab.mjs resume` and `next`. If a merge stands half done in a new container, start it again from the pushed head.

- Order of the rest: S27, S13r, S18, S19, S28, S20, S25, S14r (independent review), S16r, S17r.
- The plan change of 25 December (S26 to S28) was reviewed three times by an agent that did not write it: `autobuild/PLAN_REVIEW.md`.
- For TAS5S14r to judge (low, from the review of the merge of b0f3c081f): `noteOpening` swallows every error, so a link opened while a restore swaps rows
  answers without an audit row, and only after the write's time limit.
- For TAS5S14r, Q8 (minor, from the review of S24): `evil.test./login`, `1.2.3.4/login` and `evil.test\a` count as no web address, so such a title stays in the subject; whether a mail program makes a link of them is not known.
- Models (orders 871, 874, 877): Fable only for the one independent review of S14r; everything else Opus or Sonnet as the plan says.
- Findings outside the steps: F-TAS5-1 to F-TAS5-13 in `autobuild/FINDINGS.md`.
- Check-in: `trig_01K5ouqBah5roK3tsKCYxYvF`, minute 6.

New container: `git fetch --unshallow origin`, `pg_ctlcluster 16 main start`, `pnpm install`, `pnpm db:setup`, then `pnpm db:migrate` and `pnpm db:migrate --target test`
(setup first), then `node autobuild/ab.mjs start` (`takeover` in a new session).

Traps: K1 took 226 to 310 s by the clock against its 240 s, with 0 leaks. `packages/server/test/background/lifecycle-sweep.test.ts` missed its 10 s once beside other tests, green alone. `packages/db/test/migrate/migrate.test.ts` can miss its 5 s beside other database tests.
A red verify only in a test that compares ids or their times, green alone: known cause (order 591), run once more.
`assistant.share` stays off. TUI01 rebuilds the sign-in page and the shell: it keeps `/login`'s search member `shared` and adds the menu entry `/settings/shared`.
