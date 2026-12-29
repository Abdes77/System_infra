STATUS: DONE

# T16C, merge 4: main into the track (29 December 2026)

Parents: `cad6aace08` (`claude/final-build-t16c`) and `4117a99956` (`origin/main`). The merge is staged, not committed.

## Conflict files

Main's whole file (our side held only an older state of the same work):

- `autobuild/FABLE_OWED.md`, `docs/BUILD_REPORT.md`, `docs/KPI_LOG.md`, `docs/THREAT_MODEL.md`
- `packages/api-contract/src/contract/finance.ts`, `packages/api-contract/src/schemas/finance.ts`, `packages/server/src/procedures/finance.ts`, `packages/server/test/isolation-inputs/finance.ts`: main's T15D
- `packages/server/src/procedures/audit.ts`: main cuts the tax rows itself (`MONEY_SHOWN`)
- `packages/server/test/procedures/audit.test.ts`: main's, plus one case for the audit row of the invoicing settings
- `packages/server-admin/test/restore/swap.test.ts`, `vitest.config.ts`
- `tools/contract-frozen.json`: main's, then `pnpm contract:record`

Main's file with our additions put back:

- `.dependency-cruiser.cjs`: `T('stock')`
- `docs/ARCHITECTURE.md`: four table rows (`invoicing` twice, `inventory` twice)
- `docs/DECISIONS.md`: our T15I and T16C sections and the lines of this merge, at the end; main's text is an unchanged prefix
- `docs/OPEN_QUESTIONS.md`: our question, now `C15I-1` (main uses `C15-1` for another one)
- `docs/contracts/tenancy.md`: the clauses for `rt_stock_entry`, `rt_stock_balance` and `inventory_warehouses` in 1.4
- `packages/api-contract/src/contract/index.ts`, `packages/server/src/procedures/index.ts`: `inventory`, `invoicing`
- `packages/api-contract/test/contract.test.ts`, `packages/config/src/features.ts`: `invoicing.core`, `inventory.core`
- `packages/db/src/schema/tenant.ts`, `packages/db/src/tenant-tables.ts`, `packages/db/test/tenant-rows.ts`, `packages/db/test/tenant-tables.test.ts`, `packages/db/test/client-role.extras.json`: our five tables
- `packages/records/src/store/after-write.ts`, `condition.ts`, `history.ts`, `packages/records/test/documents/triggers.test.ts`: tables without history, `RuleContext`
- `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts`, `packages/server/test/billing-stage/matrix.test.ts`, `packages/server/test/isolation-inputs/types.ts`, `tools/seed/crm-seed.test.ts`: our feature keys, inputs and seeds
- `packages/server/test/isolation/world.ts`: main's `fingerprint` with `whole.ts`; ours are the warehouse fixtures only
- `pnpm-lock.yaml`: was regenerated before; a frozen offline install passes

## What had to be repaired

- `packages/api-contract/src/contract/index.ts`: the automatic merge had lost `finance` from the contract object.
- `packages/config/src/feature-keys.ts` (new on main): our two keys.
- `packages/records/src/store/after-write.ts`: main's new `afterSaveMany` wrote history rows for tables without history. New case in `no-history.test.ts`.
- **Index of the ledger:** main's rule "no record table has a second index over all its rows" (`list-one-read.test.ts`) came after `1602`. Tenant migrations `1606` (drop) and `1607` (concurrent build, `where deleted_at is null`) replace `rt_stock_entry_move_idx`. `1600`, `1602` and `1603` are untouched.
- **Restore:** `invoicing_settings` and `inventory_warehouses` in `EMPTY_FORMS`. The empty warehouse row holds `WAREHOUSE_UNSET`, because `legal_entity_id` is `not null`; `packages/server/src/inventory/warehouses.ts` and `packages/permissions/src/server/org.ts` read it as not set up.
- **Deletion:** the stock ledger is in `RETAINED_ON_DELETION` (kind `stockledger`; platform migration `1605` widens the check). `retainOnErasure` does not exist. Our tables are in `export-columns.ts`.
- **Assistant:** rules, card labels and titles for `inventory.warehouses.*` and `invoicing.settings.*`; both `set` procedures always ask. The invoicing part follows T15I's branch, only for the two procedures this branch has.
- `packages/server/package.json`: `@erp/stock`, and `@erp/ledger` for tests.
- `packages/server/test/finance/procedures.test.ts`: merged without a conflict but wrongly; main's whole file.
- `packages/records/test/owner/callers.test.ts`: migrations `1602` and `1603` in the list of files that name `owner_id`.
- `no-history.test.ts`: `versionActorOf` now also answers `staffId`.
- `no-history`, `invoicing/settings`, `invoicing/tax-context`, `invoicing/tax-engine` and the new `stock-ledger` test have main's undo block.
- New tests: restore of both settings rows, the empty warehouse row, deletion of a tenant with a ledger, assistant cards.
- Written again: `openapi/v1.json`, the test language, the security line, `tools/test/count-baseline.json` (main's joined with the 783 files run here, as TS7B did). Against main's baseline no test is missing; 11 titles changed, because they name a count or a range that grew.

## Lines of main lost

None by accident. No file of main is missing. Lines of main that stand differently here:

- `docs/contracts/records.md` (2), `docs/contracts/tenancy.md` (1), `tools/contract-frozen.json` (2): our clauses and the two hashes
- `packages/records/src/**` (8 files): the same lines with tables without history, `allowsInChange` and the narrower `RuleContext`
- `packages/permissions/src/server/org.ts`: a warehouse that is set up keeps its kind
- `retained.ts`, `versions.ts`: the entries above
- `templates/crm/objects/company.json`: the country rule of T15I
- Tests: counts, titles, lists and imports that grew; `assistant/run.test.ts` is only indented differently and has two more procedures; `count-baseline.json` as above

## Commands

| Command | Exit |
| --- | --- |
| `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test`, `pnpm check:migrations` (275 files, no number clash) | 0 |
| `node tools/verify.mjs --only typecheck` | 0 |
| `node tools/verify.mjs --only lint` | 0 |
| `node tools/verify.mjs --only check` | 0 |
| `node tools/checks/frozen.mjs` (54 files) | 0 |
| `node tools/checks/findings.mjs` without a mode | **1**: it only prints its usage; the file is main's |
| `node tools/checks/findings.mjs --schema`, `--report`, `--inventory` | 0 |
| Search for conflict markers outside `autobuild/archive` | none |
| `npx vitest run` over every required folder and file, plus the ones named below: 781 files passed, 1 skipped; 40,187 tests passed, 4 skipped | 0 |
| `npx vitest run packages/server/test/crm-template.test.ts` | 0 |
| `npx vitest run tools/test`, after the baseline was written | 0 |

- Also in the large run: `packages/permissions`, `packages/i18n`, `packages/server/test/{invoicing,assistant,shell,permissions,record-jobs,export}`, `procedures/inventory.test.ts`, `packages/server-admin/test/lifecycle`, `crm-upgrade`, `tools/seed`, `tools/test`, `apps/client/test/organisation-refusals.test.tsx`.
- The 4 skipped tests are skipped in main's baseline too.
- `git diff --check` reports trailing spaces in files that came from main (patches, fixtures, `docs/design/part-50.md`), no marker.
- Full `pnpm verify`, browser and accessibility suites: not run (as ordered, or not asked).

Failures on the way:

- `packages/db/test/ads-pace.test.ts`, "removes at most 100 windows older than one hour a call…": failed once in a run of 250 files (84 rows left instead of 60). Alone it passed twice, and it passed in the full `packages/db` run before and in the last run. The file is main's. Cause not looked into; it fits rows of other files in the same shared tables.
- `packages/server/test/isolation/registry-worker.test.ts`: "no scratch template", because I added a migration while it ran. Alone and in the last run it passes.

## Deviations

- The two new `merge of:` lines in `docs/DECISIONS.md` carry no `review:`: `frozen.mjs` refuses one on that form. A line beside them names `autobuild/reports/T16Cmerge4.review.md`, **which does not exist yet**. The review must cover both contract files, `packages/permissions/src/server/org.ts` and the deletion and restore changes.
- Two of our own merge lines of 24 December became change lines (same hashes, `T16Cmerge.review.md`): main's lines name the same parents, and a text can be merged once.
- `docs/HOWTO.md` (line 3394) and `docs/ARCHITECTURE.md` (lines 4120, 10146) still say `RETAINED_ON_DELETION` is empty. They are main's lines and stay; `docs/DECISIONS.md` says what holds.
- The index in `docs/design/part-16.md` has no condition; a query by `move_id` must also say `deleted_at is null`.
- Local databases only: I took the row of my first text of `1606` out of `meta.schema_migrations` in `erp_dev` and `erp_test`, then migrated again.

## Skipped

None that needs an account or a key.

## Plan changes needed

- T16C's planned migration numbers: `1605`, `1606` and `1607` are now taken (`1601`, `1604` and `1620` are free).
