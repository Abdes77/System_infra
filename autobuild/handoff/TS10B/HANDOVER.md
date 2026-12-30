# TS10B: hand-over

State of 30 December 2026. `node autobuild/ab.mjs status` says which step is next; `autobuild/PLAN_REVIEW.md` ("Round twelve", "Fable",
"When TS10BS35 ends BLOCKED") says what the orchestrator does at each stop; `autobuild/RUN.md` has the traps of a new container.

- **Chain A holds the track** (board; session `session_016VpDmjwb5yH8whsiYYDi6r`), on `claude/final-build-ts10b-e-a`, a copy of the branch of chain E
  (`claude/final-build-ts10b-e`: never push there). Check-in `trig_01EPMYqr8wErAmThHeipVgPJ`. Reports go to the chain session (`@parent`).
- **`main` is merged up to `b7b7de539b`** (the sixth merge, `autobuild/reports/TS10B.merge6.md`; before it `TS10B.merge5.md`, with 287ac68c80 in `109b0ae1ce`). TS10A, TS10S and TS7B (regions) are in.
- **23 of 44 steps are done**, the last TS10BS19 (the independent isolation review). **Next: TS10BS20.** Briefs changed by the merge: TS10BS26, 28a, 33a.
- `main` carried run files of track TUI08 at `autobuild/{PLAN_REVIEW.md,SPEC.md,plan.json,state.json}` by mistake; ours stayed. Files of other tracks under `autobuild/steps`
  and `reports` came with it and are not this track's. If the next merge conflicts there again: ours.
- **Board order 1031: each step needs one green full verify.** GitHub's green run on the track's own draft pull request counts; the gates here run the suites of the changed packages.
- The steps 16b, 28b and 32a are marked as children of a rescue, already corrected once: one that fails every attempt is blocked without a rescue, so look at it before its last attempt.
- `TS10BS16a-work.patch.gz` in this folder was a source for TS10BS16b, which is done.

## Open points

- A full `pnpm verify` on the sixth merge: the session runs it. The last one, on `e78e63b52d` before the merge, was red on two of main's tests (`TS10B.merge6.md`): `media.test.ts`,
  repaired in main since, and `trials/lock-order.test.ts`, open (`FINDINGS.md`, TSI1-merge2-F1) and able to fail again.
  `restore/kept-again.test.ts` (main's) failed once after the merge and can too (TS10B-F5).
- `test:legacy` is over its limit (669 s of 225 s on 29 December), on `main` too: TS10BS32a, and the keeper.
- Findings to enter in `FINDINGS.md` at closing, if still true: `packages/records/test/rollup/isolation.test.ts` failed four cases once under `pnpm
  test:contract:indexed` (after the merge probably over: `PLAN_REVIEW.md`, round eleven); `test:split` had ten failures in files identical to `main`'s
  (`reports/TS10B.merge2.review.md`); `packages/records/test/rollup/store-answer.test.ts`, "memory-separate" on table storage, failed once in a full run (board order 516);
  `packages/server/test/background/lifecycle-sweep.test.ts` (2,500 rows, 10 s limit) failed twice and passes alone; `totals-k3-repair.test.ts` and
  `totals-tenant-parallel.test.ts` got no parallel workers once (board order 690).
- Reviews owed on Fable: none.
