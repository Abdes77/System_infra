# T16C · Review of the merges of main and of T15D (24 December 2026)

Reviewed by a reader who did not see the work: ff6c74300 (main 3dc414200), 2c6b79db8 (T15D f3955dace), 3ba0ec5bf
(repairs). Not reviewed: what main and T15D built themselves. For every conflict file the lines each side added were
compared with the tree by a script of this review; nothing is lost or doubled, and only recounted or joined lines differ.

## Frozen contract files

- `docs/contracts/tenancy.md` (2b06f8be…): **right**. Only §1.4 differs from main's file. The grants of `erp_client` and
  `erp_admin` were read from a database with all 193 migrations and compared with the sentence: `legal_entities`,
  `country_pack_entities`, `period_locks`, `rt_invoice`, `rt_invoice_line`, `rt_invoice_tax`, `rt_stock_balance` and
  `inventory_warehouses` have `SELECT, INSERT, UPDATE`; `document_renders`, `rt_stock_entry`, `audit_log` and
  `audit_log_v2` have `SELECT, INSERT`. `rt_stock_reorder` has the default four and is rightly not named.
  T14N adds no table. All ten typed and settings tables of T15D and T16C have forced row-level security and one policy.
- `docs/contracts/records.md` (3255a106…): **right**. The lines added to main's file are exactly those T15D's branch
  added to the common base (§1.2, §1.5, §3.1, §3.2, §6.8, §6.9, §6.10, §6.15); nothing else of main's file changed.
  `docs/contracts/configuration.md` is T15D's file, main's text with one line added; `permissions.md` is main's.

Record lines: the three merge lines name the hashes the parents really hold. The two lines made change records are true:
bf6a1db8… is what T14N's merge ebeb477eb holds, f2178b62… what T15D's merge 1781bef8e holds, each on the parents the
line names, with only the clauses the line names; main's merge lines do name 42358966… and 3551e7cf… already.

## Found

1. **Low, repaired.** `docs/DECISIONS.md` said T15D and T14N add "no reading of their own". T14N had measured the
   existing suites and KPIs again; those readings are left out of `suites.json` and `kpi.json` (rightly, main's tree is
   later) and are in `docs/KPI_LOG.md`. The line says so now.
2. **Low, repaired in the text, open as work.** The line on `NOT_YET_REGISTERED` said nothing can be stored in the
   stock tables through a type. That holds for every configuration published under T15D's rule: both publish paths, the
   setup of a tenant and the template store refuse it through `stackIssues`. The record store itself does not ask, and
   main's present rule takes any well-formed table name, so a type published on such a name before this release would
   reach the table afterwards (rows of the own tenant only; the policies hold). `tools/documents/typed-check.mjs` finds
   it. The line names it now; see "Open".

No product code and no test was changed.

## The five questions

1. Contracts and record lines: above.
2. `NOT_YET_REGISTERED`: acceptable. The comparison stays exact in both directions: a new unregistered table fails it,
   and so does an entry for one of the three while the list still names it, so T16CS02b cannot forget to empty it.
3. K1: the generated cases of `finance.periods.*`, `money.numbering.*` and `inventory.warehouses.*` run with the ids of
   both tenants (1,107 cases of the three procedure files, 0 failed). `money.numbering.setNext` has no id to swap, as
   T14N wrote; part 14 case 12 covers it. `refresh` reads `warehouseVersion` in main's one statement with the right
   parameter. With `membership`, `handoff` and `workspace-host` planted, `part-16`, `part-14`, `part-14-numbering` and
   `tables` stay green (576 cases each time), so no list of `k1-selftest.mjs` needs them; a listed file does go red.
4. Restore classes: 59 restore, 60 keep, two counters, three transient, eight guard, each with its reason. A balance
   goes back only when the ledger is unchanged, because the swap refuses a changed `guard` table. The extras are the
   union and equal the database. The feature keys of all sides are in the three lists and off in every plan. The
   dependency rules only add `@erp/stock` for server and blocks, as the design says; it imports nothing itself.
5. Audit rows of `inventory.warehouse.save`: the log needs `manageMembers`. The detail holds entity ids, `allowNegative`
   and whether the address changed, never the address; every member of a workspace with `inventory.core` reads more in `inventory.warehouses.list`.

Nothing in the merges touches sign-in or the permission rules; `packages/permissions` gains tests only.

## Open

- `typed-check.mjs` must run at the release that brings the registry and the stock tables. No runbook names it yet; T15D's
  closing brief (T15DS14) writes that text.
- Older than these merges, on main: §1.4 of `docs/contracts/tenancy.md` does not name ten tables whose grants are
  narrower than the default: `design_settings`, `device_settings`, `offline_devices`, `offline_settings`,
  `offline_working_sets`, `print_outputs`, `signin_policy` (no `DELETE`), `activity`, `config_object_revs`,
  `staff_access` (`SELECT, INSERT`). The database is the stricter side, and `client-role.extras.json` has them right.
- `node tools/checks/report.mjs` exits 1 (rows of `kpi:k1` and `kpi:k1:selftest`), with the same two lines on main.
- T16CS02b must empty `NOT_YET_REGISTERED`; its brief should say so.

## Commands

`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. `node tools/checks/e2e-gate.mjs --reviewed`:
exit 0. `node tools/checks/frozen.mjs --reviewed`: exit 1 before this file existed, for its absence alone; run again after it.
Tests of the merged files (packages/records documents, packages/db contract, tenant and stock tables, api-contract,
billing matrix, inventory, finance, audit, restore swap, tools/checks, tools/documents, packages/stock): 7,854 passed, 0 failed.
Not run: a full `pnpm verify` (no product code changed), the browser suites.
