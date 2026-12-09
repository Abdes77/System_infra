# Review of the third merge of main into T08A (commit c4d64ea)

Independent review; the reviewer did not see the merge being made. Reviewed: commit `c4d64ea`
(`740acbc` of T08A with `342257b` of main, which carries track T12B: org units and groups, tenant
migration 1200), and the commit after it (`544fb16`, the measurements). Merge base: `a06f002`.

No changes needed. The resolution is correct and loses nothing from either side; no code, test
or document was changed by this review. This report is the only file written.

## How it was checked

1. The automatic merge was computed again without a working tree
   (`git merge-tree --write-tree c4d64ea^1 c4d64ea^2`, tree `ec191bf`) and compared with the
   commit. The commit differs from it in thirteen files only, exactly the thirteen that had
   conflicts; in each the difference is the removal of the conflict markers and the choice
   described below. Every other file is what git merged on its own. No conflict marker is left
   in the tree, no file of either parent is deleted or renamed.
2. `git diff c4d64ea^2 c4d64ea` for `packages/server`, `packages/db` and `packages/api-contract`
   was read: 44 files, 7919 lines added, 10 removed. Against main the merge adds only T08A's work:
   - 29 new files (the contract group `connections`, migrations 0800 and 0801 with their test,
     `adapters/egress.ts`, `connectors/**`, `procedures/connections.ts`, their tests, the
     isolation inputs `connections.ts` and the isolation file `connectors.test.ts`);
   - 15 changed files: the two indexes (`connections` next to `org`), the Drizzle definitions of
     the two tables, two lines of `client-role.extras.json`, two factories of `tenant-rows.ts`,
     the export `./connectors/registry` and the dependency `@erp/egress`, the egress exports of
     `adapters/index.ts`, `report` handed to the RPC stage (`app.ts`) and the interceptor that
     reports a handler's 500 (`middleware/rpc.ts`, with its test in `request-path/errors.test.ts`),
     `!key.startsWith('connectors.')` in the two test plans, `connectionId` in `TenantIds`, the
     connection in the isolation world, and the three connector keys in the feature-key test.
   Every file of T12B in these packages is identical to main: migration `1200_org_units.sql`,
   `procedures/org.ts`, `procedures/members.ts`, `auth/members.ts`, `contract/org.ts`,
   `isolation-inputs/org.ts`, `isolation/org-units.test.ts` and the three `procedures/org*.test.ts`.
   `packages/permissions` does not differ from main at all. `middleware/rpc.ts` only gained the
   interceptor: the feature, grant and membership checks of the request path are untouched, so
   the checks of `org.*` (feature `org.units`, grant `manageMembers`) are main's.
3. The hand-resolved files, one by one (`^1` is T08A, `^2` is main):

| File | Resolution | Finding |
| --- | --- | --- |
| `packages/server/test/isolation/world.ts` | only the header comment had a conflict; the body merged alone | Correct. Per tenant: the `http` connection with a secret (`createConnection`, T08A) and the org unit, the group and the member's place in both (`saveOrgUnit`, `saveGroup`, `setMembership`, T12B). `ids` holds `connectionId`, `orgUnitId`, `orgUnitVersion`, `groupId`, `groupVersion`; `ownIds` holds the connection, the unit and the group; `refresh` reads the versions of the unit and the group again. Against `^1` the file gains exactly main's lines, against `^2` exactly T08A's. |
| `packages/server/test/isolation-inputs/types.ts` | merged alone | Correct. `TenantIds` has the fields of both sides. |
| `packages/db/src/schema/tenant.ts` | the two blocks were interleaved by git (both start after `configState` and share `tenantId`, `id`, `key`); resolved as T08A's two tables, then main's five | Correct. Against either parent the file is one hunk of additions and nothing removed. `integration_connections.name` is `text` and `user_groups.name` is `jsonb`, as their migrations say (the one place where a wrong pick of sides would have compiled). `packages/db/test/tenant/base-tables.test.ts` compares every definition with the catalog (columns, types, keys, checks) and passes. |
| `packages/db/test/client-role.extras.json` | the two lines of T08A, then the five of main | Correct; valid JSON, no line twice. |
| `packages/db/test/tenant-rows.ts` | the two factories of T08A, then the five of main | Correct. |
| `packages/config/src/features.ts` | `connectors.core`, `connectors.http`, `connectors.slack`, then `org.units` | Correct; fifteen keys. |
| `packages/api-contract/test/contract.test.ts` | the title and the list name the keys of both sides, in the order of the registry | Correct; no assertion removed. |
| `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` | the helper plans leave out `connectors.*` and `org.units` | Correct: both conditions are there, joined with `&&`; the comments keep both reasons. |
| `apps/client/src/router.tsx` | only the header comment had a conflict | Correct. The route tree holds `/settings/organisation`, `/settings/groups` and `/settings/connections` (its own chunk). |
| `docs/DECISIONS.md`, `docs/KPI_LOG.md` | lines of both sides kept | Correct. |
| `autobuild/kpi.json`, `docs/acceptance/suites.json` | taken from main, measured again in `544fb16` | Correct at `544fb16`: K1 reads 19 of 19 tables and 49 of 49 procedures, and the records of `egress:attacks`, `connectors:leak` (T08A) and `test:org-closure` (T12B) are all present, as are their definitions in `tools/accept/suites.json` (60 suites, 16,200 s, the cap). At `c4d64ea` itself T08A's two records were missing for one commit and `kpi.json` held main's reading. |

4. Files both sides changed that git merged alone were read too: `apps/client/src/views/shell.tsx`
   (Organisation and Groups behind `org.units` and `manageMembers`, Connections behind
   `connectors.core` and `customize`), the two procedure indexes, the two catalogs (valid JSON, no
   key twice; every key of either parent is there with its text: 1571 keys from 1478 and 1451),
   `tools/accept/suites.json`, and the places where the shared documents were joined
   (`ARCHITECTURE.md`, `BUILD_REPORT.md`, `HOWTO.md`, `HUMAN_TODO.md`: additions only, no line of
   main removed).
5. The test database's catalog was read directly: all 19 tables of schema `tenant` have row
   security on and forced, one policy each, and a primary key that starts with `tenant_id`; the
   seven tables of the two tracks are granted to `erp_client` as `client-role.extras.json` lists.

## Isolation (K1)

- `pnpm kpi:k1 --gate`: exit 0. `K1: 0 leaks (505 cases, 0 failed; tenant tables covered 19 of 19;
  tenant procedures covered 49 of 49; tenant jobs covered 1 of 1)`.
- The count adds up: 408 cases at the merge base, 450 on T08A (42 more), 463 on main (55 more),
  505 after the merge. No case of either side is gone.
- 19 tables are the 12 of the base, T08A's 2 and T12B's 5; 49 procedures are the 35 of the base,
  the 7 of `connections.*` and the 7 of `org.*`.
- `pnpm kpi:k1:selftest`: green without a fault and red with each planted leak (`policy` 148
  cases failed, `membership` 10, `handoff` 6, a job without a case), so the suite on the merged
  world still finds what it is there to find.

## Seen, not changed

- The record of `kpi:k1` in `docs/acceptance/suites.json` is the run of 19:12 UTC that reads 408
  cases, 12 tables and 35 procedures. It is the same record on both parents and older than both
  tracks; the current reading is in `autobuild/kpi.json` and in the run above. Not part of what
  this merge resolved.
- The commit trailer of the review commit names the model that did the review (the session's
  attribution rule), not the name the task text gave.

## Frozen contract files

None changed: the merge differs from neither parent under `packages/*/test/contract/**` or
`docs/contracts/**`, and `pnpm check` reports `frozen ok: 52 frozen files match the manifest`.

## Third-party code

The merge copied nothing. `THIRD_PARTY.md` is T08A's file; main did not change it since the base.

## Commands run

- `pnpm verify` at `544fb16`: `verify: ok`; 396 test files passed and 9 skipped, 11602 tests
  passed and 17 skipped (the live checks, which need accounts).
- `pnpm kpi:k1 --gate` and `pnpm kpi:k1:selftest`: as above; neither changed a file.
- `pnpm test:e2e e2e/org-units.spec.ts e2e/connections.spec.ts e2e/a11y/org-units.spec.ts
  e2e/a11y/connections.spec.ts`: 8 passed (the browser specs of both tracks in one run, on one
  freshly built database). The server it started was stopped by the run.

## Files changed by this review

- `autobuild/archive/T08A/reports/merge-main-3.review.md` (this report)
