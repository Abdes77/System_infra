# TADS, hand-over

For the session that goes on from this branch. Kept current at every closed step.

## Goes on in chain C since 29 December 2026 (this branch: `claude/final-build-tads-e-c`)

The copy was made from 44d8f0c1b8. Nothing is pushed to chain E's branch. What this file says below about chain E's session, its check-in or 31 December is over.

**RESTS since 30 December 2026, 19:00 UTC, until Tuesday 5 January 2027, 21:00 UTC** (the account's week is used up). First things after it:
- a. **TADSS05d is open** (`status` says: build, attempt 1). It is built (9022e9270b), read by an independent reviewer and repaired (`autobuild/reports/TADSS05d.review.md`: no blocker, one medium repaired), pushed. **It has no full run and is not proven.** GitHub started none, because the draft 325 conflicts with `main` (autobuild/FABLE_OWED.md, FINDINGS.md, docs/DECISIONS.md, tools/test/count-baseline.json).
- b. **Do not merge `main` while 05d is open** until the board names a repaired `autobuild/ab.mjs` (order 1199: the gate can delete `autobuild/plan.json`; if it did: `git checkout HEAD -- autobuild/plan.json`, no second gate, tell the chain session). With the repaired script: take it, merge main, push, GitHub's run, `node autobuild/steps/tads-checks.mjs github TADSS05d <sha>`. Without it: databases anew and `node autobuild/steps/tads-checks.mjs save TADSS05d` alone on the machine (about 95 minutes), nothing beside it.
- c. Then `node autobuild/ab.mjs gate --wait 540`. The review it asks for is written already: a reviewer looks only at what came after it, and rewrites the file if the script deleted it (keep a copy first).
- d. What does not belong to a step comes onto this branch as a side line joined with `git merge --no-ff`; a direct commit counts as the step's in `tads-checks.mjs scope`.
- e. For the brief of 15c (put it in while no step is open): the claim's catch calls `adsAlarm('our_mistake', error.at)` for a `ClaimCheckError` after the transaction that writes `error.hold`; and 13b, 15c: `adsAlarm` is never called by who holds the tenant's row (its count would wait for the caller itself).
- f. **The cap rule: frozen, reviewed, NOT proven.** Text and models of the ninth round (freeze a2036ec3ec, last commit c3fc77a131) have an independent review with the word "start the runs" (`review-round-9.md`), and clean trials (6,486 runs of the critic, 96,043 days of the planner, 0 marks). The final runs were not made. If the local branch is gone: `git worktree add <folder> babeff3eb9`, `git am autobuild/handoff/TADS/saved/cap-9.patch` there.
  Next command, in that folder, as a tracked background command and never beside a full run: `bash autobuild/reports/cap-rule/all.sh <a new folder outside the checkout>`; about five hours in all, the same command goes on where it was stopped. `DONE` without marks: planted faults and README, one last look of the reviewer at the outputs, merge as a reviewed replan (conflicts: TADS-contract.md, TADSS22e.md, DECISIONS.md, FINDINGS.md), message to the chain session. `STOPPED`: the seed is in `log.txt`.

**To go on, in this order:**
1. `node autobuild/ab.mjs status`; a new session: `takeover --lean`, then `watchdog <id of its own check-in>`.
2. Closed: up to TADSS04b (26 of 80 steps). Next is 05d, then 15b, 02b, 13, 12b, 07c, 08a, 08c, 09a, 09c, 09b, 10b, 10c, 11b, 11c, 14, 14b, 15d, 18a. None of them needs the cap rule. 22c, 22e, 22f and 24b needed TADY in `main`: it is there.
3. `main` is merged up to ce3475a2dd (30 December 2026), with TADY (what it changed for us: contract section 17, point 6), TUP5 and TPO11; each merge has its independent review (`autobuild/reports/TADS-merge-main-*.review.md`) and all of it GitHub's green full run of 731a4984f1. **At every next merge**: another track's run files may come or go at the paths of ours (`autobuild/plan.json`, `state.json`, `SPEC.md`,
   `PLAN_REVIEW.md`, `FABLE_OWED.md`, `steps`, `reports`). Ours stay byte for byte. When `main` archives such a run, git carries ours into that archive without a conflict (its rename detection): compare both places afterwards.
4. The replan of 29 and 30 December is applied (`autobuild/PLAN_REVIEW.md`). A builder no longer runs the full run; the session does: the databases made anew (contract section 5), then `tads-checks.mjs save <step>` (about
   90 minutes), or GitHub's run with `tads-checks.mjs github <step> <sha>` (contract section 1) on the track's one DRAFT pull request (325), only while no pull request of the
   lane waits for a machine: about 25 minutes instead of 95, and this machine stays free. `tads-checks.mjs github` writes the `Verify:` line. Three local runs in a row were red with time limits of tests of `main` (TADS-F20, F21).
   A push that changes only autobuild/ or documents ends its last commit message with [skip ci].
   The container sleeps when a session only waits: what must go on runs as a tracked background command, never detached; after a wake look whether the database still runs. A step is built, checked, committed and pushed, then its full run goes.
   **Any** test run in another worktree (also a file of `tools/test`) migrates the shared local databases to that worktree's tree; then K1 and the tests here are red. An agent in another worktree runs no test; after a slip: databases anew, runs repeated.
   `ab.mjs next` deletes the review report when it issues a second review try: the reviewer writes the whole file again, and the session looks at the file before the gate.
5. 12b settles the three open points of `TADSS07d.review.md`; 10b has two rules from the review of 10d (a stop leaves whatever the currency; attack case A4-22).
6. **The cap rule is TADS's own work since order 1130** (30 December 2026). The ninth round lies on the local branch `local/tads-cap-9`, saved here as `autobuild/handoff/TADS/saved/cap-9.patch` until it is merged (from babeff3eb9: `git am`). Its state: `autobuild/reports/cap-rule/README.md` in it, with the reviews.
   Only when its final runs are green and it is merged by a reviewed replan: 13b, 15c, 20b and what depends on them; then the message to the chain session (chain A wakes TADF2). The tool does not know this: it hands out the first open step. This replaces "FIRST TASK" below.
7. Reviews owed: `autobuild/FABLE_OWED.md`, lines `| TADS |`.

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
- **Waiting on others:** chain E (TADY is in `main`, but did not build `FundsViewPort` and the call of `chargeRefusal` before each try: the three functions and the cases of "Ask of TADY"; until then `no_money_port` keeps managed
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
