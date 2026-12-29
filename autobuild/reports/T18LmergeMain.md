# T18L: merge of main at 4117a9995

Second parent 4117a9995; the common base is T15D at 20fa276b6. Static work only: no `pnpm db:migrate`, no `pnpm verify`, and no test ran against a database.

## Conflicts
- `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`: ours; git had moved them into `archive/T15D`, which is main's exactly again.
- `docs/DECISIONS.md`, `autobuild/FABLE_OWED.md`: main's whole, our lines after it.
- `docs/contracts/{permissions,records,tenancy}.md`: both texts joined; three `merge of:` lines. `tools/contract-frozen.json`: main's, then recorded anew.
- `features.ts`, `contract.test.ts` (api-contract): `ledger.core` after `money.packs`.
- `packages/db`: `schema/tenant.ts`, `tenant-tables.ts`, `client-role.extras.json`, `tenant-rows.ts`: both sides. `tenant-tables.test.ts`: 68 restore, 69 keep, nine guard.
- `packages/records/src`: main's code with our reads, refusals and exports. A cleared column that takes no null: main's `withDefaults`; our reading of the catalog is gone (`system-fields.ts`, `write.ts`, `documents.ts`).
- `packages/records/test/documents/{registry,triggers}.test.ts`, `permissions/test/matrix/part-14.test.ts`: both sides' cases and events.
- `packs/appliers.ts` (tax, then chart), `src/testing.ts`, `test/billing/support.ts`, `tools/seed/{index.mjs,crm-seed.test.ts}`: both sides.

## Repairs without a conflict
- `feature-keys.ts`: `ledger.core`, which main now asks for beside `features.ts`.
- `typed-tables.ts`, `typed-tables/ledger.ts`: `default` may be a boolean; `sru_code` and `active` name theirs. `computed.ts`, `links.ts`, `numbering.ts`, `owner.ts`: `computedPatch` on `withDefaults`.
- `1805_rt_ledger_entry_posted_idx.sql` (new): the index main asks of every document table. No number is used twice, and no migration of main creates or redefines anything of 1800 to 1804.
- `export-columns.ts`: the five ledger tables. `restore/versions.ts`: `ledger_settings` in `EMPTY_FORMS`; `VERSIONED`, `takeEmptySettings` and a case of `record-version.test.ts` follow.
- `savedEvents` (`records/src/store/saved-events.ts`), used by `ledger/accounts.ts`: main's check `assistant-actions` took the text `record.created` there for a reader of events. The events are the same.
- `finance/applier.test.ts`: two cases that ask for `ready` run with the tax applier alone; `packs/integration.test.ts` and our `ledger/accounts.test.ts` expect both parts.
- `tools/seed/inbox-demo.test.ts`: seeds as `pnpm seed` does; the ledger types get no generic record.
- Seven of our test files start and end with fresh modules (main's undo block). `ledger/refusals.test.ts` expects 0 reads of the catalog, not 1, because the default now stands in the registry.

## Removed
- Of main: nothing but lines rewritten to hold both sides (counts, titles, comments, imports).
- Of ours: `clearedToDefaults`, `columnDefaults` (above); our entry in `docs/acceptance/suites.json` (main's file).

## Good to know
- Posted journal entries now count as posted documents: an account's deletion keeps them, and asks staff for their number.
- An `insertSystemRows` draft may hold no number: T18LS09 writes it in the call that posts. T18LS09 and T18LS10 can use `writeSystemRows` and `savedEvents`.
- main has no check `neutral-words` yet (TIP1 plans it); `design-colors` passes.
- `tools/test/count-baseline.json` is main's: a new one needs a whole test run. Until then the comparison names the retitled cases (`contract.test.ts`, `tenant-tables.test.ts`, `system-importers.test.ts`, `inbox-demo.test.ts` and others) as missing.

## Checks
- `pnpm typecheck` 0, `pnpm lint` 0. The 46 checks of `pnpm check` other than `deploy-build` were run one by one: all 0. `pnpm check` as one command never ended 0 here: the first run failed `assistant-actions` (repaired), the second was cut off by a time limit of the caller during its self-test.
- `deploy-build` needs the database server: it makes, migrates and drops a scratch database of its own. It ran twice inside those two runs before this was noticed, and passed; the test databases were not opened. It was not run again.
- The cases without a database passed (contract, templates, configuration, schema, seed order, importers, project split), with every database address pointed at a closed port; the cases that need a database failed there on the connection alone.

## To run once the database is free (after `pnpm db:migrate`, for 1805)
- `packages/db/test/{tenant-tables.test.ts,ledger,documents,tenant,contract}`
- `packages/records/test/{documents,ledger,owner,links,model,store,contract}`, `written.test.ts`, `layouts.test.ts`, `records-split-store.test.ts`
- `packages/server/test/{ledger,finance,packs,money,record-jobs,export}`, `procedures/audit.test.ts`, `crm-template.test.ts`, `isolation/part-14.test.ts`, `isolation/part-15.test.ts`, `isolation/part-15-documents.test.ts`, then all of `isolation`
- `packages/permissions/test/contract`, `packages/permissions/test/matrix`
- `packages/server-admin/test/restore`, `packages/server-admin/test/lifecycle`, `crm-upgrade.test.ts`
- `packages/config/test`, `tools/seed`
- `pnpm check` (its `deploy-build`), then `pnpm verify`, `pnpm test:split`, and the new count baseline
