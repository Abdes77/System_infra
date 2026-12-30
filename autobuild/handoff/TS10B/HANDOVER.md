# TS10B: hand-over

State of 30 December 2026. `node autobuild/ab.mjs status` says which step is next; `autobuild/PLAN_REVIEW.md` ("Round fourteen", "Round twelve", "Fable",
"When TS10BS35 ends BLOCKED") says what the orchestrator does at each stop; `autobuild/RUN.md` has the traps of a new container.

- **Chain A holds the track** (board; session `session_016VpDmjwb5yH8whsiYYDi6r`), on `claude/final-build-ts10b-e-a`, a copy of the branch of chain E
  (`claude/final-build-ts10b-e`: never push there). Check-in `trig_01EPMYqr8wErAmThHeipVgPJ`. Reports go to the chain session (`@parent`).
- **`main` is merged up to `44b7b2e62c`** (as `330738ae52`; before it `2f26226093`, the seventh merge, `autobuild/reports/TS10B.merge7.md`, `TS10B.merge6.md` and `TS10B.merge5.md`). TS10A, TS10S and TS7B (regions) are in.
- **27 of 44 steps are done**, the last TS10BS23 (fields added after a move). **Next: TS10BS24.** Briefs corrected after it: TS10BS24 to 27, 28b and 36 (`PLAN_REVIEW.md`, round fourteen).
- **At a merge look at our run files first.** Main carried and then archived the run files of track TUI08, so git moved our `plan.json`, `state.json`, `SPEC.md` and
  `PLAN_REVIEW.md` to `autobuild/archive/TUI08/` without a conflict. `git diff --cached --no-renames --name-status HEAD -- autobuild` shows it; ours belong in `autobuild/`.
- **Board order 1031: each step needs one green full verify.** GitHub's green run on the track's own draft pull request counts; the gates here run the suites of the changed packages.
- The steps 16b, 28b and 32a are marked as children of a rescue, already corrected once: one that fails every attempt is blocked without a rescue, so look at it before its last attempt.
- `TS10BS16a-work.patch.gz` in this folder was a source for TS10BS16b, which is done.

## Open points

- The green full verify for steps TS10BS16b to 23 is there (last section). Before it: Four full runs so far, all exit 1 (`TS10B.merge7.md`, last section): the failures still open at the time were main's. Main has since
  repaired `shared-list`, `media`, `trials/lock-order` and `restore/swap`; the next full run is GitHub's, on the merge of `44b7b2e62c`.
  `restore/kept-again.test.ts` (main's) failed once after the sixth merge and can again (TS10B-F5, open: main did not touch it).
- `test:legacy` is over its limit (669 s of 225 s on 29 December), on `main` too: TS10BS32a, and the keeper.
- Findings to enter in `FINDINGS.md` at closing, if still true: `packages/records/test/rollup/isolation.test.ts` failed four cases once under `pnpm
  test:contract:indexed` (after the merge probably over: `PLAN_REVIEW.md`, round eleven); `test:split` had ten failures in files identical to `main`'s
  (`reports/TS10B.merge2.review.md`); `packages/records/test/rollup/store-answer.test.ts`, "memory-separate" on table storage, failed once in a full run (board order 516);
  `packages/server/test/background/lifecycle-sweep.test.ts` (2,500 rows, 10 s limit) failed twice and passes alone; `totals-k3-repair.test.ts` and
  `totals-tenant-parallel.test.ts` got no parallel workers once (board order 690).
- Reviews owed on Fable: none.

## GitHub's runs (30 December 2026)

Draft pull request 323 exists only for the full verify of finished steps (board order 1031). Every push to an open pull request starts a run, so the commits of
`ab.mjs` carry `[skip ci]` (`commit_trailer` in `plan.json`). To start a run on purpose: no pull request of the lane may wait for a machine; then push a commit without that
mark. The head that is to land must not carry it.

## Full verifies

- **30 December 2026, 17:13 UTC, 330738ae52: exit 0** (172,662 passed, 92 skipped, 4,717 s, local). It covers TS10BS16b to TS10BS23 with `main` 44b7b2e62c. On GitHub the
  browser suite was green on d3d9b65874 (run 52764679804; TS10BS22 with `main` 2f26226093). The four local runs and the one on GitHub before it were red (`reports/TS10B.merge7.md`, the comment on pull request 323).
- The next one covers TS10BS24 and later.
