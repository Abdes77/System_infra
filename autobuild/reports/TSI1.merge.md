STATUS: DONE

Merge of main (1d977f9e2b) into claude/final-build-tsi1-a-e. Everything is staged, nothing is committed.

## How the result was checked

The branch's own work is the difference f4f6bc15d6..HEAD. The merged tree was compared with main: every
file that differs from main was changed by this track, or is one of these: `packages/server-admin/src/lifecycle/delete.ts`
(below), the comment in `tools/checks/pins.mjs`, `autobuild/SPEC.md`, the staff page parts of 442d25f132
(`apps/admin/src/views/page-parts.tsx`, its test and `apps/admin/test/staff-page.tsx`; main has none), and
the files the repairs below name. `packages/records/**` and `apps/client/**` are main's. No migration of main
is changed; 4400 to 4402 are as they were.

## Conflicts that were more than two lists side by side

- **`packages/server/src/knowledge/extract.ts`**: main asks `refuseAiCall` (month, then day) and writes with
  `writeAiUsage`; this track runs the rest in `withVersion`. Both kept, main's question first and outside
  `withVersion`. So a refused page picks no version and leaves no unit. The one `UsageCounters` of main is
  used inside the run, which `withVersion` calls once.
- **`packages/server-admin/src/procedures/delete.ts`**: main moved the deletion to `src/lifecycle/delete.ts`.
  Main's file is taken; our two deletes (`automation_totals`, `automation_switches`) went to the new place,
  after the tenant's row, beside those of the experiments. Both races are tested.
- **`packages/server-admin/src/fleet/tick.ts`**: main's `budget.ts` and part `experiments`, our part
  `automations`, our sweep of the totals. Our copies of the constants and of `fleetErrorCode` are gone;
  our parts import them from `budget.ts`.
- **`packages/server-admin/src/procedures/rollouts.ts`**: both sides had exported the same cursor function.
  Main's `listCursor` stays, our `timeCursor` is gone.
- **Counts in tests, counted again**: 66 `keep` tables (64 without the feed) in
  `packages/db/test/tenant-tables.test.ts`; main had 65 and 63, `automation_units` is the one more.
- **Shared documents**: main's text, then this track's lines (`autobuild/FINDINGS.md`, `autobuild/FABLE_OWED.md`,
  row CF-8 of `docs/THREAT_MODEL.md`). Git's own result would have doubled sections both sides had taken
  from other tracks. `autobuild/kpi.json` and `docs/acceptance/suites.json` are main's: this track has no
  entry main lacks. `docs/BUILD_REPORT.md`: main's, security line checked by its tool.
- `packages/i18n/locales/ar-XB.json` was made again by `pnpm i18n:test-language`, `pnpm-lock.yaml` by `pnpm install`.
- The other conflicts were lists: main's entries first, ours after them.

## Repairs main's rules asked for

- `lockActiveTenant` (`packages/server-admin/src/automations/store.ts`) calls `lockTenant`.
- The fingerprint of the isolation world holds `platform.automation_totals` and
  `platform.automation_switches`, and every tenant of the world has a row in each. `tenant.automation_units`
  comes in by the catalog. No exemption. The migrations 4400 to 4402 have no other table that names a tenant.
- `automations-registered` found two callers of a model and seven schedules of main:
  `ai/ads-text` waits for TSI6, `intake/ai-map` is confirmed by a person, the seven schedules are housekeeping.
- Lint: two promises in `tools/kpi/automations-server/host.mjs` are marked `void`; neither can reject.
- `packages/server-admin/test/automations/part.test.ts`: the expected order of the parts has main's `experiments`.
- New test in `packages/server/test/automations/knowledge-extract.test.ts` (month and day): a page refused by
  the allowance asks no model, picks no version, leaves no unit, no record and no total; with room again it
  is the first run of its unit.
- Looked at, nothing to change: `fc.assert` with an async property (one of ours, awaited); no `postgres(` call
  of ours (e2e/db.ts has main's one, our write there hands it an object, not a text); every JSON text we send
  is encoded once; no `URL.canParse`, no money digits; `defineJob` has no `account`, and
  `packages/jobs/src/account.ts` and the check `merge-tables` do not exist on main; `autobuild/tracks/part-*.json` do not differ.

## Commands

| Command | Result |
| --- | --- |
| `pnpm install`; `pnpm db:setup`; `pnpm db:migrate` | ok, 36 files applied |
| `pnpm contract:record` | nothing to record; no frozen file differs from main |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0 |
| `node tools/checks/frozen.mjs --reviewed` | **exit 1 before the commit**, see below; exit 0 on this tree committed as a merge in a scratch clone (deleted since) |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each, on the final code |
| `pnpm api:openapi` | file unchanged |
| `node autobuild/steps/tsi1-checks.mjs fixtures` | ok; the recorded requests are unchanged and match byte for byte |
| tests: automations, server/automations, server/knowledge | 1,250 passed, 41 files |
| tests: `knowledge-extract.test.ts` with the new cases | 57 passed |
| tests: db, config, api-contract, api-contract-admin | 6,095 passed, 250 files |
| tests: server-admin automations, export-delete, restore, coverage, fleet, staff-roles, overrides, lifecycle, gate, playbooks | 1,407 passed, 1 failed of 1,408 (the order of the parts, repaired) |
| tests again: server-admin automations, coverage, fleet; apps/admin, tools/checks, tools/seed, tools/kpi/test/automations-* | 1,497 passed, 72 files |
| tests: whole folder `packages/server/test/isolation` (because `world.ts` changed) | 4,051 passed, 78 files |
| tests: server billing, background, jobs, limits, ai, experiments; packages/jobs; four isolation files | 2,147 passed, 0 failed, 3 skipped. The wrapper answers "failed" for a skip of main's in `packages/jobs/test/schedules.test.ts` that runs only with split databases |

`packages/server-admin/test/jobs.test.ts` ran too, green; its 4 split-only skips are main's as well.

## Left red, and why

`frozen --reviewed` in the working tree: it looks up main's merge records in the history of HEAD, where main is
only after the commit. Run it again right after committing the merge **as a merge** (two parents).

Not run, as the brief says: the full `pnpm verify`, `pnpm test:e2e`, K1, K2. Not run either: the split-database run.

## What a reviewer should look at first

1. Deletion: the block "Automations" in `packages/server-admin/src/lifecycle/delete.ts`, after `lockTenant`.
2. Tenant isolation: the two entries and the two rows in `packages/server/test/isolation/world.ts`.
3. The order in `runKnowledgeExtract`: allowance, version, model, usage, limits, store.
4. Permissions: `automations.read` and `automations.manage` in `packages/api-contract-admin/src/roles.ts`, owner only.
5. Restore: `automation_units` is `keep`; the two platform tables are `keep` in `restore/outside.ts`.
6. The reasons added to `packages/server/src/automations/exceptions.json`.

Deviations: the generic pieces needed no search (rule 14): nothing new was written that is not of this platform.
The scratch clone held a throw-away merge commit; no commit was made in this repository.

Skipped: none.
