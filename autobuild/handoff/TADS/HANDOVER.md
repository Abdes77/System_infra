# TADS, hand-over

For the session that goes on from this branch (`claude/final-build-tads-e`). Kept current at every closed step.

- **State:** `node autobuild/ab.mjs status`. Take over with `node autobuild/ab.mjs takeover`, then `lean on`, then
  `autobuild/ORCHESTRATOR.md`, "Start". The session's check-in belongs to the old session: make a new one.
- **Plan:** 77 steps, 22 closed (07b, the binding, the last); next in this lane is 07d. What was decided and why: `autobuild/PLAN_REVIEW.md`, "Replan of 25 December 2026" and the rounds after it.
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
- **Second session:** `autobuild/LANE_2.md`; it starts from the commit that closes 07b.
- **Rules from the board:** the repository is public (no attack steps of a fault not repaired in `main` in any pushed text); no
  `URL.canParse`; no new suite in the acceptance core; no first production caller of `ads.text` before the monthly AI limit is
  repaired in `main`; the known reds of `main` are in contract section 1.
