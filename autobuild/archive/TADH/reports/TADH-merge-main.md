STATUS: DONE

# TADH: merge of main (1071cf86f) into claude/final-build-tadh (1653cb948)

Merge base dce74b6b0. Nothing is committed: the result is staged, `autobuild/state.json` is not.

Verify: exit 0

## Conflicts (15 files)

Where both sides added entries at the same place, main's come first and the track's after them.

| File | Resolution |
| --- | --- |
| `autobuild/CHAIN_E.md` | main's version entirely |
| `autobuild/kpi.json` | main's readings; K1 then measured again on the merged code (only that line differs from main) |
| `docs/DECISIONS.md` | both; the section "Final build, track TADH" stands last |
| `docs/HUMAN_TODO.md` | both; `41-TADH-1` to `-9` stay in the advertising list, main's part 40 follows |
| `packages/api-contract-admin/src/contract.ts` | `rollouts`, `changeSets` and `advertisingManagers` |
| `packages/api-contract-admin/test/contract.test.ts` | the title names all three groups; the exact list merged to the union |
| `packages/api-contract/test/contract.test.ts` | the exact key list and title: main's `portal.domains`, `workflows.ai`, `money.entities`, `money.currencies`, `ai.builder`, then the seven `advertising.*` |
| `packages/config/src/features.ts` | the same union in the same order |
| `packages/server-admin/src/audit.ts` | read-only list: main's six and `advertisingManagers.list`; redacted input: `templates.aiPropose.description` and `advertisingManagers.setCredential.refreshToken` |
| `packages/server-admin/src/procedures/index.ts` | the handlers of all three groups |
| `packages/server-admin/src/restore/outside.ts` | `rollout_targets`, `ads_pace_tenants` and `ads_alarms` |
| `packages/server-admin/test/export-delete/export-delete.test.ts` | both cases (portal names; advertising rows) |
| `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` | the test plans leave out the new keys of both sides |
| `packages/server/test/isolation/client-functions.test.ts` | the verdicts of main's five `portal_domain_*` and the track's ten `ads_*` functions |

`packages/server/test/isolation/oauth.test.ts` is main's version, unchanged (the track never touched it): rows are
now read in a fixed order.

Files both sides changed that merged without a conflict were read: `cron.ts` (`adsManagersJob` before `fxFetchJob`,
which main's test wants last), `delete.ts`, the isolation inputs, `gate.test.ts`, `no-record-data.test.ts`,
`THREAT_MODEL.md` (row CF-8), `.env.example`, both catalogs, the lockfile. No repair was needed.

Generated files: `contract:record` had nothing to record and asked for no line; the security line, `openapi/v1.json`
and `block-catalogue.json` came out unchanged. The track never changed `docs/acceptance/suites.json`; it is main's.
Migrations of both sides have different numbers and neither changes a function of the other.

## Repair beyond the conflicts: a defect of TADHS06, not caused by the merge

The second full run was red in the track's own `packages/db/test/ads-pace.test.ts`, "does not read the windows of the
last hour to find the old ones" (`expected 5200 to be less than 2500`). It passed alone three times, but it is
not chance: TADHS07 met the same case (5104), and the test is right.

- Cause: with few windows left beside a swollen window index, PostgreSQL finds a scan and a sort of the whole table
  cheaper than the index. `ads_pace_take` then reads the whole table while it holds the bucket's lock. The plan of the red
  run itself was not recorded. The same kind of reading was made on purpose in a scratch database: 5,061 to
  15,018 rows with the old function, 8 to 93 with the new one, in the same states.
- Repair: `ads_pace_take` and the clean-up of `ads_alarm_note` (the same cursor) switch `enable_seqscan` and
  `enable_sort` off for themselves and put the caller's values back. A `set` clause of the function was not
  possible: `client-functions.test.ts` allows `search_path` only. Results, grants and refusals are the same.
- Tests: two new cases, both red on the old function (15,196 and 5,093 rows) and green on the new one. They also check
  that the caller's settings are back. No assertion or limit was loosened.
- `packages/db/migrations/platform/4100_ads_pace.sql` was corrected in place, as the briefs of TADHS06 and TADHS16
  say while the track is unmerged. The five local databases were dropped and built again; no hosted one was touched.
  One line in `docs/DECISIONS.md`.

## Commands

| Command | Result |
| --- | --- |
| `pnpm install`, `pnpm db:setup`, `pnpm db:migrate` | ok; main's 7 migrations applied to `erp_dev`; after the rebuild 148 files for `dev` and for `test` |
| suites near the merge, before the full runs | 383 files, 9,643 tests passed |
| `pnpm verify`, run 1 | exit 1: 1 failed, 56,238 passed; `tools/db/prune-test-tenants.test.ts` (outside the track, below) |
| `pnpm verify`, run 2 | exit 1: 1 failed, 56,238 passed; `ads-pace.test.ts` (repaired, above) |
| `pnpm verify`, run 3, on the final code | exit 0 in 1,347.6 s: 1,481 files and 56,241 tests passed, 48 tests skipped, as in runs 1 and 2 |
| `pnpm kpi:k1 --gate`, after the repair | exit 0: 0 leaks, 2,578 cases; tables 96 of 96, procedures 225 of 225, jobs 49 of 49 |

Logs: `.tmp/verify-TADH-merge-main.log` (run 3), `.run1.log`, `.run2.log`. Nothing ran beside the full runs.
After run 3 only `autobuild/kpi.json` was measured again (same numbers) and this report was written.

## Nothing of main was lost

No file of main is missing. Every line the result removes from main was compared, file by file, with the lines the track
itself had removed since the merge base. Those are the track's reviewed steps: the sign-in code and its fakes, the
connector lists in `registry.test.ts`, staff roles, `stack.mjs`, `jose` moved to the dependencies of
`packages/server`, table cells of the Connectors page, comments. Only these lines remain, each replaced by one that says more:

- the titles in the two `contract.test.ts` files: the same text with the track's names added;
- the comment above `REDACTED_INPUT` in `audit.ts`: now also names the manager credential;
- the last line of the key filter in `testing.ts` and `support.ts` (`'ai.builder',`): now followed by `&&` and the
  `advertising.*` condition; and the comment above each, with the `advertising.*` keys added;
- the K1 reading in `autobuild/kpi.json`: measured again.

The same comparison against the track shows its old KPI readings, the same titles and comments, and the lines of
the repair above.

## Findings outside the track

- `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff ...", timed out at 120 s in run 1 (1 of 3 full
  runs) and passed alone right after (40 of 40 in 25 s). Already in `autobuild/FINDINGS.md` (T15J, chain C, TADN-F1).
  Not changed. The line for that file, proposed id TADH-F1, is left to the orchestrator.

## Resolutions that touch tenant isolation, sign-in or permissions (independent review)

- `packages/server/test/isolation/client-functions.test.ts`: union of the verdicts.
- `packages/server-admin/src/procedures/index.ts`, `packages/api-contract-admin/src/contract.ts`: staff procedures.
- `packages/server-admin/src/audit.ts`: which calls are audited and which input is hidden.
- `packages/server-admin/src/restore/outside.ts`, `export-delete.test.ts`: a tenant's rows at restore and deletion.
- `packages/config/src/features.ts`: feature keys, all off.
- `packages/db/migrations/platform/4100_ads_pace.sql`: two definer functions of `erp_client`, the one change here that is
  new code and not a union of both sides.

Deviations: the repair in 4100 with its tests, and the rebuild of the local databases for it.
Skipped: K2 to K7 were not measured again (only K1 was asked); their readings are main's.
