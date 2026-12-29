# T09F: first merge of main

Main: `aa4710f44b09fd8453648765f42bc4293922f2e8` (merge base `4c7e7e796`), merged into `claude/final-build-t09f` at `89c6063d0`. Resolved and staged, not committed. main brought T06C's later repairs, T11E, T13E, T13F, T14E, T20E and pull request 107 (previews answer with the published rights).

## Conflicts

| File | Resolution |
| --- | --- |
| `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `autobuild/FABLE_OWED.md` | both sides, main's first, then T09F's |
| `autobuild/FINDINGS.md` | main's hunks; T09F's one line there is the same text as main's, kept once |
| `autobuild/kpi.json` | main's; K1 and K2 measured again by the two gates below |
| `tools/contract-frozen.json` | written by `pnpm contract:record` |
| `packages/api-contract/src/quota.ts` | main's `ai.tokens_month: ai.ask, aiBuilder.propose`, then T09F's `datasources.calls_month` |
| `packages/config/src/features.ts`, `packages/api-contract/test/contract.test.ts`, `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` | feature keys: main's (`portal.domains`, `workflows.ai`, `money.*`, `ai.builder`), then `datasources.core`, `imports.scheduled` |
| `packages/config/src/resolve.ts` | main's preview structure whole; data sources put on its published side (next section) |
| `packages/server/src/procedures/builder.ts` | main moved the edit rules to `packages/server/src/config-edit-rules.ts`; T09F's grant, feature rule and constant are ported there and re-exported |
| `packages/db/test/tenant-tables.test.ts` | recounted: 54 `restore` (main 53, plus `import_schedules`) |
| `packages/runtime/src/data/RuntimeDataProvider.tsx`, `packages/runtime/src/data/keys.ts` | both (`money`, then `dataSources`) |

`docs/acceptance/suites.json`, `pnpm-lock.yaml` and `packages/server/test/limits/import-job.slow.test.ts` equal main's.

## Because of the preview fix (configuration.md §8.3)

- `resolve.ts`: the resolved `dataSources` of a preview are the published ones, kept by the published roles the user holds; in a preview as roles also by those roles as published. The draft's data sources come only with both `config.edit.workflows` and `config.publish` in the published grants (`previewsDraftSources`, new, exported by `@erp/config`), and are kept by the published roles too. main's code for types, fields, roles, grants and views is unchanged.
- `procedures/data-sources.ts` (`sourceOf`): for every preview the member's published access is read anew and is the only judge of roles and grants; `heldRoleIds` of the preview (they come from the draft) are no longer used.
- What changed for people: a holder of `config.publish` alone no longer sees names and params of the draft, and no longer loses what the draft narrows or removes; a role only the draft has gives nothing even to a holder of both grants; "view as" gives nobody more than their own live roles.
- Tests: `preview.test.ts` F3-14 to F3-16 follow the rule. Three expectations changed: in F3-15 the narrowed data source for `config.publish` alone is `live`, not 404 (the answer without the header); in F3-16 a holder of both grants without the buyers role, viewing as buyers, gets nothing (new expectation); the names given are now read from `config.resolved` too. New: grants and roles that only the draft gives, a role list of the draft, a param of the draft; F1-11 has the same at the unit (`resolvePreview`). main's `packages/server/test/contract/preview-rights.test.ts` is unchanged and passes.
- The exception for both grants was kept: it does not contradict §8.3 (reason in `docs/DECISIONS.md`); §8.3, §2.12 and §5.12 now say it.

## What else main touched

- Builder help (T13E) builds its kinds from `OBJECT_KINDS` and `grantOfKind`, so `data_source` came in without its feature. `KIND_GATES` of `packages/server/src/ai/builder-help.ts` now asks for `datasources.core`; `builder-help.test.ts` and `builder-help-matrix.test.ts` hold the kind (40 sets instead of 20, one new gate).
- Import job, connectors, jobs runner, workflow schedules, `csv-import.ts`: not changed by main. Record store: only `moneyCounts` and the entity helpers; the field types are the same, so `cellText` and `matchFieldOf` need nothing new. Isolation world and inputs, billing-stage matrix, tenant tables: merged by git, checked by K1 and the tests.

## Briefs and plan

- T09FS07a: reason of the preview guard (the policy of a preview is the published one, read-only or cut to the viewed roles); a NUL character in a cell is refused or taken out per row (F7a-04).
- T09FS07b: lines of `connectors/store.ts`. T09FS08: F8-01 has one cell with a NUL character.
- T09FS09: A3 names the merged rule and main's exploit test; two more looks: the year 0000 in an indexed column (reproduce, repair by cause in `packages/records`) and `packages/db/src/migrate.ts` read anew. Its Owns and Review name both; `autobuild/plan.json` takes `packages/records/src` out of the protected paths of T09FS09 (its frozen tests stay protected).
- T09FS10: sums unchanged (core 12,155 s, all 16,200 s, 87 suites); `test:pwa` has no room any more (60 s on main), next are `kpi:rollout`, then `kpi:fleet`.
- T09FS11: line of `docs/THREAT_MODEL.md` (139); the reason in the "Try it" row.
- `t09f-checks.mjs contract T09FS01` can no longer pass (the file's hash and review report are this merge's); no remaining step runs it.

## Frozen files changed

- `docs/contracts/configuration.md` (record line at the end of `docs/DECISIONS.md`, review `autobuild/reports/T09Fmergemain1.review.md`, still to be written)

`node tools/checks/frozen.mjs --reviewed` on a throw-away merge commit of this tree (not on the branch, worktree removed) fails for that missing report only; before the merge is committed it also names three merge lines of main it cannot find in git yet.

## Commands

| Command | Result |
| --- | --- |
| `pnpm install`; `pnpm db:migrate` | exit 0; 7 files of main applied to `erp_dev` (and to the test database) |
| `pnpm kpi:k1 --gate` | exit 0: 0 leaks, 2,518 cases, tables 97 of 97, procedures 226 of 226, jobs 49 of 49 |
| `pnpm kpi:k2 --gate` | exit 0: 100 %, 13,003 of 13,003 |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| T09F's tests with the files touched (12 files, 231 tests) | first run exit 1: one new case of mine in `preview.test.ts` took over the 5 s limit; split into four cases (limit unchanged), the file alone then exit 0 (8 of 8); all twelve files passed again in the two full runs below |
| `pnpm test:contract` (the whole suite) | exit 0 in 1,688 s: 1,455 files passed, 26 skipped; 52,259 tests passed, 48 skipped |
| `node tools/checks/frozen.mjs` | exit 0 |
| `node tools/accept/run.mjs --floor` | exit 0 |
| `pnpm verify`, once, to its end | exit 0 |

Verify: exit 0 in 1726 s

Only this report changed after that run. No test was removed or loosened and no limit raised. No server was started (PostgreSQL was already running and was left running).
