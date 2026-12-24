# Review: T16C, merge of T15I (2926978b9) and its repairs (feababe35)

No changes needed. Nothing to fix was found, so no code, test or document was changed.
Independent review, 24 December 2026; the reviewer did not see the work. T15I's and T15K's own work was not judged again.

## Frozen files judged

| File | Verdict |
| --- | --- |
| `docs/contracts/tenancy.md` | Approved. §1.4 is our text plus one clause, `tenant.tax_vat_checks` has `SELECT, INSERT` only. The clause has T15I's words and agrees with the table's migration (`tenant_fn.protect`, then `revoke update, delete` from both app roles) and with `packages/db/test/client-role.extras.json`. Everything else that differs from T15I's text is our newer text (stock tables, audit logs, `hosting`). The merge line in `docs/DECISIONS.md` names the hashes of both parents and of the file as it is. |
| `packages/db/test/contract/sql-isolation.test.ts` | Approved. It is the file of the record line (51f04e9b...), taken with that line and its review (`autobuild/reports/sqlisolationslices.review.md`). The loop's statements, roles, contexts and messages are unchanged; a new case holds that the slices cover every seeded table as both roles, once each. No skip and no longer time limit. |

`tools/contract-frozen.json` holds these two hashes. No other frozen file differs from our side of the merge.

## 1. The permission change in `packages/server/src/procedures/audit.ts`: approved

- **The rule is right.** `finance.tax.registrations.list` and `finance.vat.history` need `customize`; the log now gives `{}` for the kinds `tax_registration` and `vat_check` to a reader without it. The grant is read from the same context as before.
- **List and export.** Both answer through `auditItems`, so one rule serves both. No other tenant route reads the log. The change feed stores ids, a kind and a version only, and webhooks send only events defined for them (none of `finance`, `invoicing` or `inventory`).
- **Every row that the three folders write** (all calls of `commitChange` read):

| Action | Kind | Reader without `customize` | Verdict |
| --- | --- | --- | --- |
| `finance.tax.registration.create`, `.update`, `.remove` | `tax_registration` | `{}` | right, new |
| `finance.vat.asked`, `finance.vat.checked` | `vat_check` | `{}` | right, new |
| `finance.tax.settings.set` | `legal_entity` | cut to the shown members | safe; stricter than `finance.tax.settings.get`, which every member may read |
| `finance.period.lock`, `.reopen` | `period_lock` | whole | right: `finance.periods.list` gives day and reason to every member |
| `finance.document.render` | `document_render` | only with read access to the document | unchanged |
| `invoicing.settings.set` | `invoicing_settings` | whole | right: all seven stored members are in `invoicing.settings.get`, open to every member |
| `inventory.warehouse.save` | `warehouse` | whole | right: every member reads these values in `inventory.warehouses.list`; the address is never in the row |

- **The new test proves it.** It fails with the rule removed, and also with either of the two kinds left out (three runs, file restored after each). It covers the five actions, the list, and the export as CSV and JSONL.

## 2. The four `finance.ts` files

T15K's nine and T15D's three procedures are there once each, with feature, grant and effect as on their branches. Each has its isolation input with a swapped id (`finance.vat.history` takes none). The four new reads are in the list of the billing-stage matrix; changes are judged there from their `effect`. The shared error mapping keeps every code and reason of both sides. Permission cases: `packages/permissions/test/matrix/part-15.test.ts` for `finance.tax`, `packages/server/test/finance/periods.test.ts` for the period locks.

## 3. Changed tests and `periodAreas()`

- `packages/server/test/finance/procedures.test.ts`: no assertion lost. The exact comparison now holds twelve procedures, and the nine are still counted.
- `periodAreas()` gives the same five areas in the same order. `PERIOD_AREAS` is used nowhere any more.
- Counts of `packages/db/test/tenant-tables.test.ts`: 59 + 3 = 62 restore, 60 + 1 = 61 keep; the reason stands beside them.
- `packages/permissions/test/matrix/part-14.test.ts` (two events, not one) and `packages/config/test/format/field-options.test.ts` (one named unique field) come from T15K and T15I, have their cause in the code and compare exactly.

## 4. Lines lost, doubled or older

A script compared every file outside `autobuild/`, except the lock file, with both parents and the three merge bases. Every line missing from one side was rewritten by the merge or changed on purpose by T15K or T15I (such as the starter rates). No older version won, no removed line came back, no entry is doubled. `packages/server/test/isolation/world.ts`, the restore classes, the client-role extras, the feature lists, `packages/server/package.json` and `pnpm-lock.yaml` are unions.

The claim about K1's self-test holds: with `membership`, `handoff` and `workspace-host` planted, the two part-15 isolation files stay green (6 cases each time), while a listed file goes red for each leak.

## Open, no fault of this merge

- Note: the log shows whole whatever kind it does not know. A later step whose rows only a grant may read must add its kind; the merge report says so too.
- Note: rows of `invoicing.settings.set` also hold earlier bank accounts, which `invoicing.settings.get` no longer shows. A holder of `manageMembers` sees them. Reasonable for an audit log.
- Note: `finance.periods.*` has no case in `packages/permissions/test/matrix/`, so K2 does not count it. The refusals are tested in `periods.test.ts`. This comes from T15D.

## Commands

| Command | Exit |
| --- | --- |
| `node tools/checks/frozen.mjs --reviewed` | 0 (53 files) |
| `node tools/checks/e2e-gate.mjs --reviewed` | 0 (0 exceptions) |
| `node tools/verify.mjs --only typecheck` | 0 (answered from the cache) |
| `node tools/verify.mjs --only lint` | 0 |
| `node tools/verify.mjs --only check` | 0 |
| `pnpm test` over the audit, finance, invoicing, inventory, isolation, billing-stage, builder-grants, routes, api-contract, database contract, table list, field-option and part-1x permission tests | 0 (118 files, 6,452 passed) |

Not run: a full `pnpm verify` (no product code changed), the browser suites, the KPI commands. The merge report's totals for the whole test suite were not repeated.
