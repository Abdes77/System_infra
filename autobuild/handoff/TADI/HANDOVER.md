# TADI: where the track stands

- Branch `claude/final-build-tadi-e`; `main` 3709b473e is merged (the first merge, f4948a84c, was read independently:
  `autobuild/reports/TADImergemain.review.md`; the second one was not, its conflicts were the same kind of additions).
- 13 of 40 steps are done. The run is **paused on purpose** in `ab.mjs`; TADIS01 was issued but never started.
- **TADIS21, one lock per Page, is built and reviewed on Fable** (ce16a15b0): `withPageFieldsLock` in `packages/server/src/page-fields-lock.ts`.
  It stands beside the script; why, and what that asks at closing: `autobuild/PLAN_NOTES.md`, "Taken over by chain E", point 1.
- Nothing else is free: TADIS01 needs TADS in `main` (TADK and TADH are there); the Meta subscription in 09b and 11c also TADF2S04h; 10d TADM; 14b TADV.
- To go on when TADS is in `main`: merge it, `node autobuild/ab.mjs takeover` (a new session), `resume`, build TADIS01.
- Everything the later steps must take in is in their briefs and in PLAN_NOTES; the KPIs were not measured since the merges.
- Full `pnpm verify` on cc86a0f11 (the lock after its review, main 3709b473e merged): exit 0 (3637 s), 114,901 tests passed, 25 December 2026.
- Looked through again on 25 December 2026 for steps that need only TADK, TADH and `main`: **none**. The nearest is the landing address of
  05c: TADK's `parseLanding` leaves about ten lines, and its six attack cases all need TADS's ads and accounts. The open route (13a) finds the
  tenant in `ads_routes`, the switch (04b), the binding (07b), the procedures (15a) and the simulated leads (02c) all write or read TADS's tables or tests.
