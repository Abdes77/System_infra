# Track TAS5: where the run stands (26 December 2026, 18:25 UTC, chain F)

Chain F builds this track on `claude/final-build-tas5-f`. 25 of 29 steps are done and reviewed (S20 is the last).
Main b0f3c081f is merged (e87bddf13, `autobuild/reports/merge-main-b0f3c081f.md`; its independent review is the `.review.md` beside it). Main c235e15c7 is merged too (984fc70ab7, `autobuild/reports/merge-main-c235e15c7.md`; full verify green, 93 minutes). Its independent review: PASS (`.review.md` beside it); M1 is in `autobuild/FINDINGS.md` for TAS8's code, L2 and L3 in the brief of S14r. Next: TAS5S25, then the merge of main f8100f0f8 (T15D, TIMPS1, repairs 26; conflicts in six files of texts, names and tables) before TAS5S14r, so that the independent review sees the merged code.

- Before `resume`: nothing is left. `test:a11y` was measured on 25 December, 23:56 UTC: 45 passed in 372.8 s of 566 (S20 compares with this entry).
- **Do not merge main between S28 and S20:** two checks of S20 measure from the commit of S28.
- After S16r's gate: copy its line `three parts: <n> passed` and the seconds of each part into the closing merge.
- Order of the rest: S25, S14r (independent review), S16r, S17r.
- The plan change of 25 December (S26 to S28) was reviewed three times by an agent that did not write it: `autobuild/PLAN_REVIEW.md`.
- For TAS5S14r to judge (low, from the review of the merge of b0f3c081f): `noteOpening` swallows every error, so a link opened while a restore swaps rows
  answers without an audit row, and only after the write's time limit.
- For TAS5S14r, Q8 (minor, from the review of S24): `evil.test./login`, `1.2.3.4/login` and `evil.test\a` count as no web address, so such a title stays in the subject; whether a mail program makes a link of them is not known.
- Start no full `pnpm verify` that reaches the server tests on a Saturday from 07:30 to 10:30 UTC (F-TAS5-4, b).
- For TAS5S14r, Q1 (low, from the review of S13r): the generated pairs hold no filter that compares a literal with no field, so they do not prove that such a literal is cut; `packages/server/test/assistant/screens.test.ts` has cases of its own for it, not run by that reviewer.
- A report line a check looks for (`Verify: exit 0 ...`, `Mutation: red`) starts at the beginning of the line: S13r lost an attempt by a list dash. A full `pnpm verify` takes 69 to 93 minutes.
- Models (orders 871, 874, 877): Fable only for the one independent review of S14r; everything else Opus or Sonnet as the plan says.
- Findings outside the steps: F-TAS5-1 to F-TAS5-13 in `autobuild/FINDINGS.md`.
- Check-in: `trig_01K5ouqBah5roK3tsKCYxYvF`, minute 6.

New container: `git fetch --unshallow origin`, `pg_ctlcluster 16 main start`, `pnpm install`, `pnpm db:setup`, then `pnpm db:migrate` and `pnpm db:migrate --target test`
(setup first), then `node autobuild/ab.mjs start` (`takeover` in a new session).

Traps: K1 took 226 to 310 s by the clock against its 240 s, with 0 leaks. `packages/server/test/background/lifecycle-sweep.test.ts` missed its 10 s once beside other tests, green alone. `packages/db/test/migrate/migrate.test.ts` can miss its 5 s beside other database tests.
A red verify only in a test that compares ids or their times, green alone: known cause (order 591), run once more.
`assistant.share` stays off. The way back after sign-in is main's `/login?next=`; the page `/settings/shared` registers its own entry (S28).
