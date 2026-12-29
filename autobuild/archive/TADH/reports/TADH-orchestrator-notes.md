# TADH: orchestrator's notes at the pause

Paused 22 December 2026, about 16:55 UTC, on the owner's order (typed by the owner in chain B's session at 16:46 UTC).

## Where the track is

- Branch `claude/final-build-tadh`; 13 of 21 steps closed (TADHS01 to TADHS12, with 12a). `main` is merged up to 1071cf86f.
- TADHS13 ("Pacing, stops and the alarm rule"), attempt 1: **built, its gate has not run and its review has not begun.** Its full
  `pnpm verify` ended with exit 0 at 16:51 UTC (`.tmp/verify-TADHS13.log`, a file that exists in this container only).
- Open after it: TADHS14a, 14b, 15, 16, 16b, 17, 18, then the closing (`autobuild/CHAIN.md`, "A track session", step 6).
- No pull request. No agent, server or test run is left running. The check-in task `trig_01GxyN9uefvmbx77wLVUo9mR` is disabled.

## The next action on resume

1. `git fetch origin main`; do not merge while a step is issued (see "Lesson" below).
2. `pg_ctlcluster 16 main start`; `node autobuild/ab.mjs resume`; then `node autobuild/ab.mjs gate --wait 540` for TADHS13. Do not
   start its builder again: the work is in the PAUSE commit. If the container was replaced, `.tmp/verify-TADHS13.log` is gone and the
   gate will ask for it: run the full `pnpm verify` into that file first, as the step's brief says, and in a new session
   `node autobuild/ab.mjs takeover` before `resume`. A new container also needs `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`.
3. The gate then prints the review of TADHS13 (opus, high). The builder's deviation to judge: `noteAnswer` resets the stop streak
   only after a 2xx answer, and TikTok stops do not double.
4. Enable the check-in again.

## Findings and notes for later steps

- TADH-F1 22 Dec, TADHS06 review: packages/db/test/storage-state.test.ts failed once (30 ms timer race), alone 3 of 3, full verify exit 0
- TADH-F2 22 Dec 05:00 UTC, TADHS06 gate after review: pnpm kpi:k1 --gate once "1 leaks (2368 cases, 1 failed)", repeat at once 0; failing case name not kept by tool; full verify exit 0 before
- **TADH-F3** 22 Dec, TADHS07 review: packages/server/test/auth/signin-social.test.ts ("every token column of auth.account stays null") failed once in a full verify; alone 5 of 5, repeated full verify exit 0; likely two timestamps 1 ms apart (not proven).
- **TADH-F2, second time** 22 Dec ~08:05 UTC, TADHS07 gate after review: `pnpm kpi:k1 --gate` once "1 leaks (2401 cases, 1 failed)", repeat 0. The isolation suite then ran alone 5 times: 0 of 12,005 cases failed. Case name still unknown; a time limit under load is likely, not proven (slowest cases with the 5 s default: "restore_stage_put and restore_swap" 5.6 s, "TINB attack 4" 5.6 s). Print repair of 1ec1f01b8 taken after it.
- **TADH-F3, second time** 22 Dec, TADHS09 review: signin-social.test.ts failed once in `pnpm test packages/server/`; alone and full second run green. (T11E had a repair of it, see autobuild/archive/T11E/reports/T11Esigninsocial.review.md on main.)
- **TADH-F4** 22 Dec, merge of main: tools/db/prune-test-tenants.test.ts red once in a full verify (120 s timeout), alone 40 of 40, later full runs green (already known in FINDINGS).
- For the TADHS16 attacker: 4100 `ads_hold_clear`/`ads_hold_get` have no index forcing; clean-up with a very long open transaction not measured (reports/TADH-merge-main.review.md).
- Lesson: the gate arms its guard when it ISSUES the next step. To merge main between steps: merge, commit, then expect one guard failure on the next gate if the step protects paths main changed; TADHS10 attempt 1 failed only for this (merge of main after issue, protected `packages`), not for the builder.
- For the TADHS18 builder (put in its prompt): autobuild/reports/TADHS10.review.md line 31, APP_DOMAIN on test hosting gives a wrong redirect address; also grep all TADHS*.review.md for points left for TADHS18.
- For TADHS18 too: docs/ARCHITECTURE.md request limit 262 144 bytes must mention maxRequestBytes (TADHS11 review).
- For the TADHS14b prompt: discovery door per Q41.419 (corrected in TADHS12 review): GET, POST on fixed list; the check in accounts.ts door 'discovery'.
- For the TADHS15 prompt: read "For TADHS15: what it must still demand" of reports/TADHS12.md; ruling: LinkedIn createAccount that names a page needs that page as target (the brief's table says "no": stricter wins).
- For the closing message / TADS: never send Microsoft findTargets nor LinkedIn sendResults without element; see "For TADS" in reports/TADHS12.md.
- TADHS14b prompt: read reports/TADHS12.review.md; the door answers with `reason`, sendDiscovery turns that into the TypeError of its brief.
- TADHS15 prompt + TADHS14a: `sendWire` callers must not be able to ask Meta for fields=access_token (TADHS12 review).
- For TADHS16 attacker + TADM/Meta binding (closing message): accounts.ts does not check Meta `fields`; confirm none lists our business's accounts.
