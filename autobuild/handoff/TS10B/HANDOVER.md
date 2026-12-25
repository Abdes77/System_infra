# TS10B: hand-over

Kept by the track session of chain E, branch `claude/final-build-ts10b-e`. `autobuild/state.json` and
`node autobuild/ab.mjs status` say which step is next; `autobuild/RUN.md` has the traps of a new container.

- **Parked on 25 December 2026, 14:55 UTC**, by the chain session, until it writes again (after the weekly reset, 31 December 21:10
  UTC). 19 of 42 steps are done and reviewed, the last TS10BS16. The run is paused in `ab.mjs`. If the board gives the track to
  another chain, that session goes on and this one pushes nothing.
- **Reports go to** `session_01LiNex3EWvEKm6pVDSwp3dq` (chain session of chain E since board line 888). The check-in
  `trig_0176G4DtWtw3JosfwGZQKS9y` is off; switch it on when the build goes on (another session makes its own).

## The unfinished step: TS10BS16a

Its builder was stopped, the step is **not proven and not reviewed**. The working tree was cleaned; the work is
`TS10BS16a-work.patch.gz` in this folder, against the commit before the one that adds it.

- Built: the refusal in `records.importCsv` (`procedures/csv.ts`), `inbox.reply` asking before it claims (`reply/job.ts`), the error's text
  and API document, `test/records-moving/callers.test.ts`, two lines in `docs/DECISIONS.md`. Whether every "Done when" item holds was
  not checked by anybody but the builder, who wrote no report.
- Ran on this work: typecheck, lint and check exit 0. A full `pnpm verify`: **exit 1**, 110,866 passed, 1 failed:
  `packages/records/test/rollup/store-answer.test.ts`, "memory-separate" on table storage (board order 516, not of this step). A second
  full run was stopped after 13 minutes and says nothing.
- Owed: that file run alone, a full verify with exit 0 and its line in the report, the report, the gate, the review the plan names.

To go on: `git pull`; new container: `RUN.md`, point 1. `node autobuild/ab.mjs takeover` in a new session.
`gzip -dc autobuild/handoff/TS10B/TS10BS16a-work.patch.gz | git apply`, `node autobuild/ab.mjs resume`, `next`: it prints the build of
TS10BS16a again (still attempt 1); start that agent, it finds the work in the tree. After its review: `pause` **before** the last gate, then the plan
change below.

## State and open points

- `main` is merged up to `f4948a84c`. The next merge is planned at the stop after TS10BS18; TS10S is in `main` since 25
  December, 14:26 UTC (pull request 245), so the second hold of `PLAN_REVIEW.md` ends with that merge.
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
