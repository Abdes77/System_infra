# TADF2 (Binding: Meta): hand-over

Kept current by the track's session. Newest state: `node autobuild/ab.mjs status` and `git log`.

## 29 December 2026: chain A carries the track on

- **Branch now** `claude/final-build-tadf2-a` (a copy; push only here). Run taken over; the chain session is `@parent` of the track's session. Holds main 4117a9995.
- Seven files conflicted and were joined; typecheck, lint, check, the tests of the Meta wire (all) and of `advertising/platforms/meta` and `advertising/transport` (6,009) pass. No full verify yet: S04d's builder runs it.
- **TADS, TADM and TADR are not in main**, so S04d is the only step that can be built, and it needs the cap rule.
- **The cap rule** (contract section 12 of TADS, order 891), folder `autobuild/reports/cap-rule/`: the first fresh reading ended on 30 December, 02:15 UTC: NOT PROVEN. One harmless mark ("shut with money", 1 in 49,276 runs) and five planted faults no model finds are left; the rule changed in ten points. Next: a second fresh agent closes these, on seeds nobody used; then one review on Fable that did not see the work. Until both say PROVEN, S04d is not built.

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
