# TIMPSC: where the track stood on 30 December 2026, 18:25 UTC (points 2 and 3 below are done since: main 4695771d6c, first load 340.96 kB; the run goes on with S04)

Branch `claude/final-build-timpsc`, build session `session_01Mqro99JDQmjVuR8Bdjs5Vh`, chain session `session_01Mqro99bdfY6PbkSeyZdbo5`. The run is paused for the usage limit of the week, until 5 January 2027, 21:03 UTC.

**Done:** TIMPSCS01 to TIMPSCS03 of 11, each with a green whole run of its own and an independent review. S03's run (172,532 tests) was on main 44b7b2e62c; its review changed no code, so nothing waits for a whole run. No work is unfinished and the tree is clean.

**Next, in this order:**

1. Start PostgreSQL if the container was stopped (`pg_ctlcluster 16 main start`).
2. With the run still paused, take the newer main: `git merge --no-ff --no-commit -X no-renames origin/main`. Keep this run's own `autobuild/{plan,state}.json`, `SPEC.md`, `PLAN_REVIEW.md` and steps; lists that both sides append to keep both. `git diff --stat origin/main...HEAD -- autobuild/archive` must be empty. Then `pnpm install --frozen-lockfile`, typecheck, lint, check. Never merge or pick while a step is open: it cost S01 an attempt and the gate can delete `plan.json` (order 1199).
3. Main came in after S03, so the first load of that main is the new base (`autobuild/steps/_common.md`, "When the session merged main after S03"): on a clean checkout of it `K6_STEP=TIMPSC-main pnpm kpi:k6 --gate`, and its row carried over.
4. `node autobuild/ab.mjs resume`, then `next`: S04, the page.

**Waits for others:** S09 and S10 for TIMPS2 in main; the chain session says when.

**For the closing:** the stricter case 6 of `packages/server/test/isolation/intake-cases/suggest.ts` (`autobuild/PLAN_REVIEW.md`, "After the review of TIMPSCS02"), before the last whole run. Two known limits for the hand-over: with TIMPC's settling (spec, section 9) and TIMPSC-F1 (`autobuild/FINDINGS.md`).
