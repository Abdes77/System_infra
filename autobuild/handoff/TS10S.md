# TS10S, hand-over (25 December 2026, 06:10 UTC): closing

All 8 steps done and reviewed; run archived in `autobuild/archive/TS10S/`; `main` 3709b473e merged (09ae5b2ff). After the merge
typecheck, lint, check and both `--reviewed` checks exit 0. Still to do, in this order:

1. Independent review of the merge 09ae5b2ff (staff permissions, lock order): report `autobuild/archive/TS10S/reports/TS10SMERGE2.review.md`.
   Fable stood at 88 % of the week, so it runs on opus at high, with a line in `autobuild/FABLE_OWED.md`.
2. `pnpm verify` (running since 06:08 UTC), then `pnpm test:e2e`, `pnpm kpi:k1 --gate` (its time limit: orders 327 and 402), `pnpm kpi:k2 --gate`.
3. Delete this file; push; pull request `Final build, TS10S: ...` as a draft, ready when its checks are green; `subscribe_pr_activity`.
4. "ready" to session_016RdqYhGuzd8qWTWriut11c with the `Deploy:` line (platform migration
   `3310_record_type_moves_staff_permissions.sql`; no variable, no start-up check) and the reading of deleted files (only
   `autobuild/specs/TS10S`). Never merge. Check-in trig_01TTfnUhVkR1qaUjYjAL1sCx stays until "merged".
