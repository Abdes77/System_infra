approved with repairs

# T16C · Review of merge 4 (73076e7491: cad6aace08 and main 4117a99956), 29 December 2026

Reviewed by a reader who did not see the merge being made. One repair, in a test. No product file was changed.

Changed frozen files (in the merge, not by this review; `packages/*/test/contract/**` is as on main):

- `docs/contracts/tenancy.md` (415ea52d…): right. Only §1.4 differs from main. Its new grants are those of the local databases.
- `docs/contracts/records.md` (fc1b4edd…): right. Only §1.5 (one sentence) and §6.13 (the exception for `history: false`) differ.

## Findings

1. **Low, repaired: no test held that the restore marker cannot be saved.** `WAREHOUSE_UNSET` is a well-formed id, so a client can
   send it as `legalEntityId`. The code refuses it (`unknown_entity`), but with a planted fault that accepts it all 55 tests of
   the warehouses stayed green. `packages/server/test/inventory/warehouses.test.ts` now sends it in the case "refuses an entity that is
   unknown, malformed or of another tenant alike"; the fault fails there. The title is the same, so the count baseline holds.
2. **Low, open: three sentences of main are out of date.** `docs/HOWTO.md` ("Keep a table after deletion") and `docs/ARCHITECTURE.md`
   (lines 4120 and 10146) call `RETAINED_ON_DELETION` empty. The merger names them and `docs/DECISIONS.md` says what holds. Left as they
   are, because a track does not rewrite main's text.

## The seven points

1. **Isolation, permissions.** The five tables have forced row-level security and the one policy `tenant_isolation`, and the grants of the
   contract (read from `erp_dev` and `erp_test`). `world.ts` adds the warehouse fixtures only; `fingerprint` is main's.
   `saveOrgUnit` is the only writer of `org_units.kind`; its lock and its refusal are held by tests. `allowsInChange` asks the read rule
   too for named actions; the narrower `RuleContext` changes no caller.
2. **Migrations.** `1605` keeps main's three kinds and adds one, in the form of `1517`. `1606` and `1607` were run over the old index;
   the migrator drops an invalid index before it builds again. `1606` is the first migration that drops an index; `check:migrations` allows it.
3. **Restore, deletion, export.** Every reader and writer of `inventory_warehouses` was followed: `listWarehouses` and `lockedRow` give null for the
   marker, `warehouseSettings` and `isSetUpWarehouse` leave the row out, a save refuses the marker (finding 1). The ledger is a `guard`
   table, so balances cannot stand beside a warehouse that a restore made unset. `export-columns.ts` has every column of the five tables.
4. **History.** `afterSave`, `afterSaveMany` and `afterRemove` are the only callers of `writeVersion(s)` and all three honour `history: false`.
   `owner.ts`, `links.ts`, `numbering.ts`, `documents.ts` and `write.ts` go through them. `written.ts` and the import's restore step only read,
   and are right for rows that never change. The online step 0300 is as `docs/DECISIONS.md` says; `history` shows no entry whatever it wrote.
5. **Assistant.** Both `set` procedures are `always`; a permit does not run them. Cards name the unit and the company, and another tenant's id
   hides the card.
6. **Tests.** No test of main is gone, skipped or loosened. Titles that changed name a list or a range that grew. The two reshaped cases
   (`field-options`, `triggers`) still compare exact lists. The baseline's sums are right (145,859 tests, 86 skipped; main 145,460 and 86),
   and every file it names exists.
7. **Decisions.** Main's `docs/DECISIONS.md` is a whole, unchanged prefix. No file of main is deleted; every line of main that differs
   was read and is one of ours joined to it.

## Planted faults (each taken out again)

Caught, 19: marker not left out by `warehouseSettings`; marker counted as set up in `org.ts`; marker shown by the list; no unit lock in
`org.ts`; no share lock for a posting; history written by `afterSaveMany`; the same by `afterRemove`; read rule left out of
`allowsInChange`; no empty form for warehouses; ledger not retained; index fill locks written-once rows; recalculation locks them; delete rules reach them;
stored formula allowed on them; ledger entries unseen by `typesWrittenByOthers`; `inventory.warehouses.set` not `always`;
`invoicing.settings.set` without `customize`; company id not named on the card; export column missing (caught by
`packages/server/test/export/export-secrets.test.ts`; `lifecycle/export.test.ts` and `export-delete.test.ts` do not see it).
Not caught at first, 1: finding 1.

## What I ran

| Command | Result |
| --- | --- |
| `vitest run` on `server/test/inventory`, `permissions/test/org`, `no-history`, `triggers`, `stock-ledger`, `record-version`, three `db` table tests | 13 files, 272 passed |
| `vitest run` on `server/test/{isolation,invoicing}`, `procedures/{inventory,audit}`, `permissions` matrix parts 15 (invoicing) and 16, `api-contract/test` | 110 files, 5,147 passed |
| `vitest run` on `server-admin/test/{restore,lifecycle,export-delete}`, `records/test/owner`, `list-one-read`, `server/test/assistant` | 93 files, 2,471 passed |
| After the repair: `server/test/inventory`, `procedures/inventory`, `export-secrets` | 4 files, 68 passed |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, after the repair | 0, 0, 0 |
| `node tools/checks/migrations.mjs`, `node tools/checks/frozen.mjs` | 0, 0 |
| `1605`, `1606`, `1607` in one rolled-back transaction of `erp_test`, over the old check with a row of each kind and over the old index | passed |

- A first run that joined the second and third row was stopped at my own time limit of ten minutes, without a result; it was split and run again.
- In the rolled-back transaction `1607` ran without `concurrently`, which a transaction does not allow. Both local databases have it applied
  as written, with a valid index.
- Not run: full `pnpm verify`, browser and accessibility suites, the split target, and a new database built from nothing.

## What I read

- `autobuild/RULES.md` (rules for reviewers), `CLAUDE.md`, `autobuild/reports/T16C-merge-4.md`, the opening parts of `T16Cmerge.review.md` and `T16Cmerge3.review.md`.
- The difference to main in full: `packages/{permissions,records,server-admin}/src`, the migrations, `packages/db/src` without `schema/tenant.ts`,
  `api-contract/src`, `config/src`, `server/src/{assistant,procedures,testing.ts}`, `docs/contracts`, `docs/DECISIONS.md`, `docs/ARCHITECTURE.md`, `docs/OPEN_QUESTIONS.md`.
- `server/src/inventory/warehouses.ts`, `server/src/invoicing/settings.ts` (from the checks of a patch to the end), `restore/versions.ts`, `lifecycle/retained.ts`,
  `lifecycle/kept-tables.ts`, `store/written.ts`, parts of `store/{owner,links,computed,documents}.ts`, `db/src/migrate.ts`.
- The changes in main's tests, partly by a script that lists the lines of main that are gone; the baseline by a script, title by title.
- Not read line by line: the invoicing arithmetic and tax code (`amounts`, `compute`, `tax-*`, `terms`), `plan-input.ts` and their tests, which
  came with reviewed steps of T15I and T16C.
