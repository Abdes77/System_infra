# TS10B: hand-over

State of 29 December 2026. `node autobuild/ab.mjs status` says which step is next; `autobuild/PLAN_REVIEW.md` ("Round twelve", "Fable",
"When TS10BS35 ends BLOCKED") says what the orchestrator does at each stop; `autobuild/RUN.md` has the traps of a new container.

- **Chain A holds the track** (board; session `session_016VpDmjwb5yH8whsiYYDi6r`), on `claude/final-build-ts10b-e-a`, a copy of the branch of chain E
  (`claude/final-build-ts10b-e`: never push there). Check-in `trig_01EPMYqr8wErAmThHeipVgPJ`. Reports go to the chain session (`@parent`).
- **`main` is merged up to `3e7bada16`** (`bb55015c0`; `autobuild/reports/TS10B.merge4.md`, its review `TS10Bmerge4.review.md`). TS10A and TS10S are in.
- **The plan change is applied**: board orders 764 and 810, the merge, the gates, TS10BS16b, and two new steps (28b, 32a): 44 steps, 19 done and
  reviewed, the last TS10BS16. **Next: TS10BS16b**.
- `state.json` still names TS10BS16a as the step under way (paused, not issued). `replan` takes it out: the run is paused and the step is marked as a child of a
  rescue, so it is allowed. It also marks the new steps (16b, 28b, 32a) as such children, already corrected once: one that fails every attempt is
  blocked without a rescue, so look at it before its last attempt. The tree must be clean before (`replan` parks what lies in it). Then `resume`, `next`.
- `TS10BS16a-work.patch.gz` in this folder is a source for TS10BS16b, not a state: its brief says what applies.

## Open points

- No full `pnpm verify` with exit 0 exists on the fourth merge: the one run had four failures in two test files, both repaired after it (`TS10B.merge4.md`,
  "Commands"). The next full run is TS10BS35; GitHub runs one on a pull request.
- `test:legacy` is over its limit (501 s of 225 s), on `main` too: TS10BS32a, and the keeper.
- Findings to enter in `FINDINGS.md` at closing, if still true: `packages/records/test/rollup/isolation.test.ts` failed four cases once under `pnpm
  test:contract:indexed` (after the merge probably over: `PLAN_REVIEW.md`, round eleven); `test:split` had ten failures in files identical to `main`'s
  (`reports/TS10B.merge2.review.md`); `packages/records/test/rollup/store-answer.test.ts`, "memory-separate" on table storage, failed once in a full run (board order 516);
  `packages/server/test/background/lifecycle-sweep.test.ts` (2,500 rows, 10 s limit) failed twice and passes alone; `totals-k3-repair.test.ts` and
  `totals-tenant-parallel.test.ts` got no parallel workers once (board order 690).
- Reviews owed on Fable: none.
