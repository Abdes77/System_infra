# TS10B: hand-over

Kept by the track session of chain E, branch `claude/final-build-ts10b-e`. `autobuild/state.json` and
`node autobuild/ab.mjs status` say which step is next; `autobuild/RUN.md` has the traps of a new container.

- 25 December 2026, 11:00 UTC: 18 of 42 steps done and reviewed, the last TS10BS15. TS10BS16 is started.
- `main` is merged up to `f4948a84c`. The next merge is planned at the stop after TS10BS18.
- **A plan change waits and is NOT applied:** `plan-next.patch.gz` in this folder (TS10BS17 to TS10BS36: board orders 764 and 810, the
  reports of TS10BS14a and TS10BS15). TS10BS16 and TS10BS16a do not need it. Before TS10BS17 is issued: `ab.mjs pause` before the gate
  of TS10BS16a, then `gzip -dc autobuild/handoff/TS10B/plan-next.patch.gz | git apply --3way --index`, keep both sides of
  `docs/DECISIONS.md`, `validate`, commit without the patch file, `replan`, `resume`.
  To decide at the stop after TS10BS34: `test:legacy` over its limit.
- Open findings: `test/rollup/isolation.test.ts` of `packages/records` failed four cases once under
  `pnpm test:contract:indexed`, cause unknown, passed in two runs after; `test:legacy` took 501 s against its 225 s;
  `test:split` had ten failures in files identical to those of `main` (`reports/TS10B.merge2.review.md`).
- `packages/server/test/background/lifecycle-sweep.test.ts` (2,500 rows, 10 s limit) failed twice in the review of TS10BS15 and passes
  alone; in the gate of TS10BS15 `test:legacy` failed once and passed when run again: `totals-k3-repair.test.ts` and
  `totals-tenant-parallel.test.ts` got no parallel workers (the second is board order 690).
- Reviews owed on Fable: none yet; the first is TS10BS19 (`PLAN_REVIEW.md`, "Fable"). Until 31 December 21:00 UTC no Fable in this
  account (board orders 871, 872): Opus at high, and a line in `autobuild/FABLE_OWED.md`.
