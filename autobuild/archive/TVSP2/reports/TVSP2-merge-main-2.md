STATUS: WIP, not reviewed (see "Not proven" and "Open")

# TVSP2 · Third merge of main (5067f0a71), undo blocks, balanced shards

29 December 2026. Not run here: a whole `pnpm verify`. GitHub's run of pull request 196 is the measurement.

## Merge (commit f20875b39), 32 conflicts

| Files | Resolution |
| --- | --- |
| `docs/DECISIONS.md`, `docs/KPI_LOG.md` | both sides, main's lines last |
| `ads-wire-linkedin/src/ads.ts`, `ads-wire-meta/src/media.ts` | main's `isUrl`; our two cases with many calls stay and pass |
| `packages/jobs/src/worker.ts` | main's file; it has the seam `scheduleEveryMs` itself |
| `packages/server/src/middleware/rpc.ts` | main's file (request path of sign-in and permissions). Our faster `METAS` is gone |
| `packages/config/src/server/tenant-store.ts` | main's file and our one call of `keepParsed` |
| `db/test/change-feed-read`, `feed-roles`, `server/test/feed/expire-job` | main's: databases of their own instead of waiting for a lock |
| `server-admin/test/plans/billing-policies` | main's way of comparing its own plans |
| `server/test/inbox/ai/kpi` | main's reading of KINB9, with our undo block |
| `db/test/migrate/support.ts` | main's `ownDatabase`, `dbUrl`; our `scratch(target)` for the split run |
| `server/test/procedures/support.ts` | ours: the CRM template is seeded once a worker (`crmVersion`) |
| `db/test/id/id.test.ts` | main's generator of its own, and our undo block |
| `jobs/test/schedules.test.ts` | both; main mocks `@erp/db` there now, so the file starts with fresh modules |
| `apps/client/test/page-data-settings.test.tsx` | main's case per page, with our stopped clock |
| the other 15 test files | main's cases and imports, our undo block |

Beyond the conflicts:
- `vitest.config.ts` joined without a hand; compared with main: `workersFor` (half of the CPUs), the reasons and `ALONE_FILES` are main's, except `implies.test.ts`, which TVSP2S06 took out of that list.
- `tools/db/prune-test-tenants.mjs`: our connection takes `types: JSON_TYPES`, which main's new check `json-types` asks for.
- `tools/contract-frozen.json`: `pnpm contract:record` had nothing to record; no frozen file differs from main.

Tests of ours removed (10), both for code that is gone:
- `packages/jobs/test/testing.test.ts`, the 8 cases of "runJobsUntilIdle, option concurrent" (only our KINB9 used the option);
- `packages/server/test/request-path/procedure-metas.test.ts`, 2 cases (our `METAS`).

## Product code that differs from main

- `packages/config/src/format/document.ts`, `src/server/tenant-store.ts`: `keepParsed`, a published template version is checked once per process. Measured on this merge, sum of the case times without it and with it: `builder-access-rules` 17.4 -> 12.5 s, `builder-field-round-trip` 9.2 -> 6.5 s, `builder-rollback-features` 17.6 -> 13.9 s. One reading each.
- `packages/db/src/testing.ts`, `packages/records/src/testing.ts`: test helpers; nothing outside tests imports them.
- Nothing in sign-in, permissions or tenant isolation.

## Undo blocks

BLOCKS

## Shards

Method and constants: `docs/DECISIONS.md`, "TVSP2 shards". Written to fail first: with Vitest's split the size case fails on main's tree (predicted 660 to 873 s a shard, mean 786 s).

Predicted for this tree, 3,221 files, 5 of them without a duration: **754 s for each of the 8 shards** (difference under 1 s), on a machine of average speed.

What this cannot repair: the same shard took 846 s in one run of main and 624 s in the other. That is the speed of GitHub's machines, not the split; of the 624 to 1,125 s, the split explains about 660 to 873 s.

## Checks

CHECKS

## Not proven

- The speed on GitHub, and every test file that was not run here (list above).
- The durations come from main's layout, where the files with undo blocks had a process of their own.

## Open

OPEN
