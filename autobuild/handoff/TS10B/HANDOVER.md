# TS10B: hand-over

Kept by the track session of chain E, branch `claude/final-build-ts10b-e`. `autobuild/state.json` and
`node autobuild/ab.mjs status` say which step is next; `autobuild/RUN.md` has the traps of a new container.

- 25 December 2026, 07:27 UTC: 17 of 42 steps done and reviewed, the last TS10BS14a. TS10BS15 is started.
- `main` is merged up to `f4948a84c`. The next merge is planned at the stop after TS10BS18.
- Waiting for the plan, to be written into the briefs at the next pause (briefs are guarded while a step runs):
  - TS10BS32, TS10BS35: `test:moved` and `rehearse:typemove` stand outside the acceptance list (board order 764, 3).
  - TS10BS28: since chain C's bundle the restore renumbers every column named `version`
    (`packages/server-admin/src/restore/versions.ts`, order 810); the generated tables have such a save counter.
  - TS10BS21 and later: `castFields` in `packages/records/src/move/sql.ts` cannot copy forward once a type is `moved`
    (`reports/TS10BS14a.review.md`).
- Open findings: `test/rollup/isolation.test.ts` of `packages/records` failed four cases once under
  `pnpm test:contract:indexed`, cause unknown, passed in two runs after; `test:legacy` took 501 s against its 225 s;
  `test:split` had ten failures in files identical to those of `main` (`reports/TS10B.merge2.review.md`).
- Reviews owed on Fable: none yet; the first is TS10BS19 (`PLAN_REVIEW.md`, "Fable").
