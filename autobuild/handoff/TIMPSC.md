# TIMPSC: where the track stands (30 December 2026, 21:20 UTC)

Branch `claude/final-build-timpsc`, build session `session_01Mqro99JDQmjVuR8Bdjs5Vh`, chain session `session_01Mqro99bdfY6PbkSeyZdbo5`. The run is paused for the usage limit of the week, until 5 January 2027, 21:03 UTC.

**Closed:** TIMPSCS01 to TIMPSCS03 of 11, each with a green whole run and an independent review.

**Built, not reviewed:** TIMPSCS04, the page (d9ace4c865). Whole run exit 0, 173,550 tests in 5,866 s, on main 4695771d6c. First load 341.14 kB; the base is 340.96, at most 0.3 more.

**Half built:** nothing.

**Next, in this order:**

1. `pg_ctlcluster 16 main start` if the container was stopped.
2. `node autobuild/ab.mjs resume`, `next`: the independent review of S04, then the gate. S04 is an open step until then: no merge of main, no pick, no change of plan or briefs before it is closed.
3. If the reviewer changed code that S05 may not change, a whole run comes first (`autobuild/steps/_common.md`, "Reviews").
4. Pause, then the newer main: `git merge --no-ff --no-commit -X no-renames origin/main`, this run's own `autobuild/{plan,state}.json`, `SPEC.md`, `PLAN_REVIEW.md` and steps kept, lists that both sides append to keep both, `autobuild/archive` equal to main's. Install, typecheck, lint, check. Then the first load of that main: on a clean checkout `K6_STEP=TIMPSC-main pnpm kpi:k6 --gate`, and its row carried over.
5. Briefs, then `replan`:
   - S06b and S07: a plan made by a known profile leaves tables and columns out on purpose, and `open` names them (`type_unknown`, `column_unmatched`). The words must not say "not understood". The answer does not say which profile made the plan (from TIMPVW, its S05, not reviewed when it was told).
   - The frame of S04 against TIMPS's contract of preview, load and report (`packages/api-contract/src/contract/intake/{preview,load,report}.ts` at f8d3c62224): `report.get` answers any run of the project with the schema of `runs.get`; tables are named by key.
   - What S04's report says "For the next steps".
6. S05, the files.

**Waits for others:** S09 and S10 for TIMPS2 in main; the chain session says when.

**For the closing:** the stricter case 6 of `packages/server/test/isolation/intake-cases/suggest.ts` (`autobuild/PLAN_REVIEW.md`, "After the review of TIMPSCS02"), before the last whole run. Two known limits for the hand-over: with TIMPC's settling (spec, section 9) and TIMPSC-F1 (`autobuild/FINDINGS.md`).
