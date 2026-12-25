# TADS, hand-over

For the session that goes on from this branch (`claude/final-build-tads-e`). Kept current at every closed step.

## Parked on 25 December 2026, about 15:10 UTC (the account's week was at 95 percent)

The chain session wakes the old session after the weekly reset, Thursday 31 December 2026, 21:10 UTC. If the board gives the track to another chain before that, that chain goes on from this branch on a copy, and nothing more is pushed here.

**To go on, in this order:**
1. `node autobuild/ab.mjs status`; the run is paused. A new session: `takeover --lean`, then `watchdog <id of its own check-in>`. The old check-in is `trig_01CSGNTCkrEJ95HuphqidXRf` (switched off, not deleted): the old session switches it on again.
2. **The step in hand is TADSS07d: BUILT, its gate passed, NOT REVIEWED** (commit ff9a8aaa00; full verify exit 0 in 2,938 s, 112,460 tests; report `autobuild/reports/TADSS07d.md`). Owed: its independent review (planned on fable: money) and the gate after it; no second full verify unless the review changes code beyond what contract section 1 allows.
   `node autobuild/ab.mjs resume`, then `next`: it hands out that review. Let the reviewer judge first: an unread day on which nothing came has no row in the report (`figuresThrough` shows that days are missing) instead of a row with `known: false`. The container restarted during the first full run, cause not found; the second run is the proof.
3. Then 10d, 04b, 05d, 15b, 02b, 13, 12b, as plan.json has them, and after them 07c, 08a, 08c, 08b, 09a, 09c when no second session took those six. None of them needs the cap rule. Blocked by it: 13b, 15c, 20b, and whatever depends on them. The tool does not know this: it hands out the first open step, so before it reaches 13b the rule must be proven.
4. The cap rule's first task (below), by a fresh reader.
5. Reviews owed on Fable, when the week is under 70 percent: `autobuild/FABLE_OWED.md`, lines `| TADS |`; from today 02d, and 07d when its review ran on opus.
`main` was last merged here at fccd63fb6 (25 December, 01:34 UTC) and has moved on; it is merged at closing. The files of the early landing (pull request 244) are the same in `main` and here.

## What holds

- **State:** `node autobuild/ab.mjs status`. Take over with `node autobuild/ab.mjs takeover`, then `lean on`, then
  `autobuild/ORCHESTRATOR.md`, "Start". The session's check-in belongs to the old session: make a new one.
- **Plan:** 77 steps, 22 closed (07b, the binding, the last); 07d is built and waits for its review. What was decided and why: `autobuild/PLAN_REVIEW.md`, "Replan of 25 December 2026" and the rounds after it.
  The rules every step reads: `autobuild/steps/TADS-contract.md` (11 fees, 12 caps, keys and pauses for money, 13 what lowers,
  14 quote, charge, start, 15 what the bindings must give).
- **A `build` action that names `fable` is started on `opus`, `high`** (contract section 2). Reviews on `fable` stay on `fable` while the
  account's week is under 70 %; above it on `opus`, `high`, with the line in `autobuild/FABLE_OWED.md`.
- **The cap rule is not proven; 13b, 15c and 20b carry "DO NOT BUILD YET".** State and figures: `autobuild/reports/cap-models/README.md`. FIRST TASK, agreed with
  the chain session on 25 December 2026 (after the reset): a fresh reader on Opus, high, that did **not** plan the rule, first READS THE TRACES of (1) repeated writes, (2) counters that begin
  anew, (3) an account shut although there is money, and only then proposes a change of contract section 12. It is a money rule: its one required review follows
  `autobuild/COORDINATION.md` section 13. After it both models run again, then every planted fault; then the one confirming message on the seven cap verdicts (TADF2, TADR).
  The traces as they came out: `autobuild/reports/cap-models/run-2026-12-25/`. The same again, one at a time, about a minute each, never beside a full verify (in that folder's parent):
  `X=1 node mine5.mjs 60000000 2000001` (above the money), `... 5000001` and `... 9000001` (shut with money);
  `K=1 X=" " node critic5.mjs 60000 all 100001` and `... all 200001` (a raise above what is there), `... norefund 300001`, `... norefundnoanew 400001` (the calm case: only
  repeated writes). The runs are bounded by time, so a faster machine sees more days than the figures name. All of them and the planted faults: `bash missing.sh <folder>`.
- **The chain session of chain E** is `session_01LiNex3EWvEKm6pVDSwp3dq` since 25 December 2026, 11:16 UTC (orders 878 and 888); not `@parent`.
- **Reviews on Fable:** none on this account until the reset (31 December, 21:00 UTC); they run on Opus, high, with the line in `autobuild/FABLE_OWED.md`.
- **Never beside a full `pnpm verify`:** any other test run, model or agent that computes. It takes about 61 minutes here (3,644 s).
- **A step is committed by the gate only.** A stop hook asks for commits while a step is open: do not.
- **Waiting on others:** TADY (the three functions and the six cases of "Ask of TADY"; until then `no_money_port` keeps managed
  charging closed), TADR (`registerCapUnits`: until its live check is true no cap leaves, so no managed start at a platform with a
  cap), TADM (`registerBalance` for TikTok), chain F (`defineJob({ account })`; our eight jobs say `records`).
- **Early landing: done** (pull request 244, in `main` since 25 December 2026): 25a's ten files and nine of packages/ads (02d, 02c), the same there as here. `main` is merged at closing; the review of step 01 names the files that will conflict.
- **What others build on** is the table "For the waiting tracks" of `autobuild/PLAN_REVIEW.md`. Named here at the chain session's wish, for TADV (TADVS06): `adsReport` in `packages/server/src/advertising/report/report.ts` is the one
  server function behind `results`; the public report reads it, so both show the same numbers. It answers the whole rows (`feeMinor` null when nobody knows it, `known`) and `customersKnown` from step **07d** on, and no longer an unknown fee as 0; the procedure `results` over it is step 25c.
- **Second session:** its brief is `autobuild/LANE_2.md`, its starting commit 1cd82eca0572947fbc5a498f82e011a2328a6828. It does NOT start by itself: the chain session starts it when higher groups leave a place free, and looks again after the
  reset (31 December 2026, 21:00 UTC). Until then this lane goes on alone in the order of plan.json; when the lane starts later, take the newest `autobuild: replan` as its starting commit and check the "Overlap" of LANE_2.md against what is closed by then.
- **A cut of the binding for `main`** (not made on 25 December 2026, by the chain session's decision; for after the reset, if TADR or a binding starts before TADS is in `main`). NOT tried. It is step 07b, `git diff 4f90e1958 c9d81c07d`, less what is not in `main`:
  - new files under `packages/server/src/advertising/`: `binding.ts`, `binding.type-cases.ts`, `core/refuse.ts`, `core/objects.ts`; under `packages/server/test/advertising/`: `binding.test.ts`, `binding-setup.ts`, `seams.test.ts`, `text-lengths.test.ts`, `wrapped-only.test.ts`;
  - what they stand on and `main` lacks: `src/advertising/wire.ts` (of 07a, the copy of the contract) with `contract-copy.test.ts`, and the type `AdsAccountRow` of `accounts/rows.ts`, which `binding.ts` imports: either `rows.ts` goes too, with what it imports, or the type alone moves to a file of its own first;
  - changed in `main`: `transport/wire-types.ts` (becomes one re-export) and its test;
  - the three shared files, one line each: `.dependency-cruiser.cjs` (`T('ads')` in the server's row), `packages/server/package.json` (`@erp/ads`), `pnpm-lock.yaml` (made anew by `pnpm install`, not copied);
  - NOT in it: the import lines of `accounts/{managed,routes}.ts`, `core/owned.ts`, `report/*.ts`, their tests and `test/advertising/support.ts`: these files are not in `main`.
  It needs a trial on `origin/main` (typecheck, lint, check, the tests named) and its own review, because it touches the dependency rules.
- **Rules from the board:** the repository is public (no attack steps of a fault not repaired in `main` in any pushed text); no
  `URL.canParse`; no new suite in the acceptance core; no first production caller of `ads.text` before the monthly AI limit is
  repaired in `main`; the known reds of `main` are in contract section 1.
