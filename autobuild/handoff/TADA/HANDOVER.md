# TADA: hand-over, 1 January 2027

Parked by the chain session of chain E (board order 1343), not finished. Work goes on from 5 January (chains A, C, D) or 7 January 21:00 UTC (chain E).

- **Branch:** `claude/final-build-tada-d-e`, from `claude/final-build-tada-d` (69cb1ecc74). No pull request is open.
- **Main:** merged once, at 2efc83bb8 (31 December). The join was reviewed by an agent that did not see the work: no MUST, two SHOULD. One is repaired (only staff set the planner's values), the other is for later steps (`NOTES.md`, last section).
- **Steps:** 10 of 39 closed, all of them before this session. TADAS04d is open (built, its build gate passed, its review not started).

## What this session did

1. Judged the 29 open steps against `main`. Three need nothing of TADS, TADM or TADC: TADAS04d, TADAS08, TADAS02c, in this order. All others wait for TADS, behind TADAS01.
2. Joined `main` and repaired the joined tree. `readBusiness` now reads through `readKnowledge` with `advertisingReader`: only facts for everyone, nothing when `ai.sends` is off.
3. Made the reading of facts faster (TADA-F5: 500 facts under 800 ms was red on this machine). Reviewed: two rare differences, both repaired with tests inside TADAS04d.
4. Compared the three briefs and their gates with the code and corrected them (`NOTES.md`; `docs/DECISIONS.md`, "Final build, track TADA").
5. Built TADAS04d.

## Half done: TADAS04d, the brief and its places

Built and pushed as `954de926ab`. Its build gate passed on 1 January: the 169 tests of the step, typecheck, lint, check, and all tests of `packages/server`, `packages/server-admin` and the five apps that use them (order 1263). Three of the eight parts were red once and green on the second run (see "Tests and checks").

- Still owed: **its review, on Fable at high effort**, by an agent that did not see the work, and the gate after that review. The code decides which internal facts reach a model, so nothing may be built on it as finished before.
- The reviewer should look hardest at: a fact for members only or any fact at `ai.sends` off; a person named alone in a fact `brands`, who is taken for a brand, so that the name stays in every text of the brief; the two repairs in `sentences.ts`; `factsMayLeave`, which may know the switch of `knowledge.core` up to 30 seconds late.
- Two of the step's four attempts were lost to a mistake of the coordinator, not of the builder: `tada-checks.mjs` was changed after the step was issued, and the guard put the old one back. Change a file of `autobuild/steps` only between steps, before `next`.

## Free steps left

- **TADAS08**, the AI task. Brief and gate are ready.
- **TADAS02c**, sixty bad plans as data. Brief and gate are ready. Its gate asks for the whole `pnpm verify`, which covers all three steps.

Neither is begun. The cases of TADAS02c that `guard` and `assemble` refuse cannot run until TADAS09c and TADAS11a exist: its report must say that they have never been played.

## What the next builder does first

1. `git fetch`, check out the branch, `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test`.
2. If TADS is in `main` by then: merge `main` first and let TADAS01 follow after the three free steps. If not: no second merge is needed for them.
3. `node autobuild/ab.mjs takeover`, a check-in of its own, `node autobuild/ab.mjs watchdog <id>`, `node autobuild/ab.mjs resume`, `node autobuild/ab.mjs next`.
4. `next` names the review of TADAS04d and says it was already issued. No agent was ever started for it: start it, on Fable, high (while the account's Fable usage is under 70 percent; else COORDINATION section 13).
5. Then TADAS08, TADAS02c and the whole verify. After that the run waits for TADS: pause it before TADAS01 is issued.

## Look again when TADS is in main

- The three gates were changed from `needs tadk tads tadw` to `needs tadk tadw` for these steps only, with the reason in `docs/DECISIONS.md`. Each review has to confirm that nothing assumes TADS and to list what to look at again; that of TADAS04d is not made yet.
- The platforms' country fees are a line of their own (order 1103), and the customer pays the sales tax as its own line (order 1270, point 16). No free step shows either; they belong to TADAS07b, TADAS07c and TADAS13.
- With `ai.sends` off every fact looks gone. TADAS05 and TADAS10d must ask `factsMayLeave` first, and the claims check of TADAS12c needs a reader of its own, or a customer's running ads would be paused by that switch (`NOTES.md`).

## Tests and checks

- Green on the joined tree before TADAS04d: typecheck, lint, check, all of `packages/db`, `server/test/isolation`, K1 (0 leaks).
- **The whole `pnpm verify` has not run on this branch since the join**, and no browser suite.
- Tests that were red once and green when run again in the gate of TADAS04d, all outside the track: `intake/sources/airtable-connector`, `sites/door/proof`, `sites/door/counters`, `connectors/account-oauth`, `images/memory`, `share/shared-get`. Their cause was not looked into.
- `server-admin/test/lifecycle/archive.test.ts` was red in the last two hours of 31 December UTC, with main's own code (TADA-F6).
