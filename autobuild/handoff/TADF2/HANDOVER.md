# TADF2 (Binding: Meta): hand-over

Kept current by the track's session. Newest state: `node autobuild/ab.mjs status` and `git log`.

## 29 December 2026: chain A carries the track on

- **Branch now** `claude/final-build-tadf2-a` (a copy; push only here). Run taken over; the chain session is `@parent` of the track's session. Holds main 4117a9995.
- Seven files conflicted and were joined; typecheck, lint, check, the tests of the Meta wire (all) and of `advertising/platforms/meta` and `advertising/transport` (6,009) pass. No full verify yet: S04d's builder runs it.
- **TADS, TADM and TADR are not in main**, so S04d is the only step that can be built, and it needs the cap rule.
- **The cap rule** (contract section 12 of TADS, order 891), folder `autobuild/reports/cap-rule/`: read by two fresh readers and one independent reviewer (`review.md`, 30 December): **NOT PROVEN**, so S04d is not built (order 891) and no agent runs. What fails: while a platform is not confirmed, a person's limit set after a cap of ours gives no sign (reviewer's model, `review/model.mjs`, class B, seed 102679: 72.28 too much for 83 minutes; the text promises 50). The exact sentence to change is in `review.md`, finding 1; it is a change of the rule, so TADS (chain C) decides it and it must be tested again. Also open: findings 3 to 6 (accounts shut wrongly), wording 7 to 10, and the sentences no model tests (`review.md` answer 5 and section 3).
- **Not touched by the failure, as far as read:** limit = counter of the reading + `moreMinor`, rounded down (tested, `review.md` section 4). Open for S04d itself: whether the second lower step takes one of the day's places (finding 10).
- **The booked country fee** (order 1107): "treat it as a small refund" is NOT enough, `review.md` answer 7.
- **Go on:** when section 12 is proven, compare it and `review.md` section 4 with the brief S04d and PLAN_NOTES "The verdicts", correct the brief, `node autobuild/ab.mjs resume`, `next`. The run is paused. Order 1031: the green run of the own draft PR replaces the local full verify.

## Before (chain E, until 25 December 2026)

- **Chain session:** session_01LiNex3EWvEKm6pVDSwp3dq since 25 December 2026, 11:16 UTC (board orders 878, 888).

- **State, 25 December 2026, 08:45 UTC: PAUSED, waiting.** 15 of 37 steps are closed: every step that needs nothing missing but one. No agent runs, the tree is clean, everything is pushed.
- **Branch** `claude/final-build-tadf2`, holds main d4c2ca2bc (merge ad9b315f9). Plan, reviews and asks: `autobuild/plan.json`, `PLAN_REVIEW.md`, `PLAN_NOTES.md`.
- **Next: S04d** (the account's limit), as soon as the chain session writes "cap rule confirmed" (on 25 December, 11:21 UTC: NOT proven on its final text) for TADS's rule on the cap (seven cases, PLAN_NOTES 25 to 31). Compare the confirmed text with the brief and with PLAN_NOTES "The verdicts" first; then `node autobuild/ab.mjs resume` and `next`.
- **Then S05a**, when TADR, TADS and TADM are in main: merge main, `node autobuild/steps/tadf2-checks.mjs needs`, S05a. Its report ends with "Plan changes needed:": correct briefs and frozen cases, replan.
- **Go on in another session:** `node autobuild/ab.mjs takeover`, then `autobuild/ORCHESTRATOR.md`. No BUILD on Fable: a retry the tool sends to Fable runs on Opus, high (plan `notes`). Pause BEFORE the last gate of a step when a replan is to follow; a replan during a rescue also sweeps up uncommitted files of `autobuild/`.
- **The next merge of main:** the list REFUSED in `packages/server/test/advertising/transport/reach.test.ts` conflicts with TADL2's; "Merge notes:" in `autobuild/reports/TADF2S04i.md` say how to join it. The other traps of a merge are in S05a's brief.
- **Reviews owed:** S18 (isolation) and S19 (money) on Fable, S20 on Fable when it changed a file they read.
- **Findings without details here** (order 685): TADF2-door-2 (S17a), TADF2-door-3 (TADM). The chain session has them.
- **For others, sent to the chain session:** TADC (lead ids as text in `objectIds`, S04i in main first), TADI (`subscribeLeads` needs a reading, S04h), TADR (the speaker, the United States rule), TADS (the cap).
