# TS10B: hand-over

Kept by the track session of chain E, branch `claude/final-build-ts10b-e`. `autobuild/state.json` and
`node autobuild/ab.mjs status` say which step is next; `autobuild/RUN.md` has the traps of a new container.

- 25 December 2026, 11:00 UTC: 18 of 42 steps done and reviewed, the last TS10BS15. TS10BS16 is started.
- `main` is merged up to `f4948a84c`. The next merge is planned at the stop after TS10BS18.
- The plan is up to date with board orders 764 and 810 and with the reports of TS10BS14a and TS10BS15 (`PLAN_REVIEW.md`, rounds eleven
  and later). To decide at the stop after TS10BS34: `test:legacy` over its limit (`RUN.md`).
- Open findings: `test/rollup/isolation.test.ts` of `packages/records` failed four cases once under
  `pnpm test:contract:indexed`, cause unknown, passed in two runs after; `test:legacy` took 501 s against its 225 s;
  `test:split` had ten failures in files identical to those of `main` (`reports/TS10B.merge2.review.md`).
- `packages/server/test/background/lifecycle-sweep.test.ts` (2,500 rows, 10 s limit) failed twice in the review of TS10BS15 and passes
  alone; `test:legacy` failed once in its gate and passed when run again (causes unknown, not of this track by reading).
- Reviews owed on Fable: none yet; the first is TS10BS19 (`PLAN_REVIEW.md`, "Fable"). Until 31 December 21:00 UTC no Fable in this
  account (board orders 871, 872): Opus at high, and a line in `autobuild/FABLE_OWED.md`.
