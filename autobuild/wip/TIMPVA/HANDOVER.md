# Hand-over, track TIMPVA (kept current by the track session)

Read `autobuild/state.json` first; this file says what the state does not.

- **Done:** plan (two review rounds, `PLAN_REVIEW.md`), TIMPVAS01 (built, reviewed).
- **TIMPVAS02:** see `state.json`. Its review may change files of the gate's hash; then the full verify is repeated.
- **Built ahead**, in `autobuild/wip/TIMPVA/` as patches, because `ab.mjs` issues one step at a time:
  - `TIMPVAS03a.patch`: built and reviewed (both reports inside). When the step is issued: `git apply` it
    without `TIMPVAS03a.review.md`, run the gate; when its review is issued, the review report is there already:
    apply the reviewer's changes (`TIMPVAS03a-review.patch`) and run the gate.
  - `TIMPVAS03.patch`: the source, on top of 02 and 03a (with the review changes of 03a); built, its gate tests passed (1,789);
    report inside, review running.
- **Briefs** of 03, 03b, 04a, 04, 05 were corrected after three readings (`autobuild/wip/TIMPVA/readings/`).
  Points marked SUSPECTED there count only when a test shows them.
- **For the chain session, once TIMPVAS04a's tests show them:** the shared sign-in code (G1: a refresh ends a
  running read as `signed_out`; G3: a wrong client secret marks connections dead) is outside this track.
- **Next command:** `node autobuild/ab.mjs start`, then the loop of `ORCHESTRATOR.md`.
- `autobuild/wip/TIMPVA/` and this file are deleted when the last patch is used, at the latest at closing.

## TIMPVAS02 at 02:20 UTC, 25 December 2026

- Built and reviewed (`TIMPVAS02.review.md`; the connector unchanged, one test strengthened). `TIMPVAS02.patch` holds both, in case the machine is lost.
- Full verify, first run: **exit 1**, 97,002 tests in 4,419 s, four red, all outside the track:
  `packages/server/test/isolation/experiments.test.ts` (attack 6, a pgboss relation that does not exist),
  `packages/server/test/support/staff-access-flow.test.ts`, `packages/server-admin/test/audit-usage/audit-usage.test.ts`,
  `packages/server-admin/test/logs/logs.test.ts`. It is to be repeated once on a fresh `erp_test` with nothing beside it
  (the three lines of the brief), then the gate.
- `next-plan/` holds the corrected plan and briefs of 03 to 05. They go into `autobuild/` between two steps:
  copy, `ab.mjs validate`, `ab.mjs takeover --lean`, `ab.mjs watchdog <id>`, `ab.mjs next`.

## 03:15 UTC

- The repeat of the full verify for TIMPVAS02 runs since about 03:10 UTC, detached: `.tmp/s02-full.log`, exit code in
  `.tmp/va-verify-TIMPVAS02.exit`. Green: report line "Verify: exit 0", then the gate. The review is done already.
- Beside it: review of TIMPVAS03 (worktree `va-s03`), build of TIMPVAS03b (worktree `va-s03b`); both test after it.
- Two faults of `connectors/call.ts` are repaired on `claude/chain-f-repairs-7` (chain session, 02:41 UTC), not here.
- `TIMPVAS03b.patch`: the list of files, written on top of `TIMPVAS03.patch`, not tested yet.
