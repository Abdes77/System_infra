# T16C · Merge of T15I (24 December 2026)

One merge commit, no rebase, no squash, not pushed. T15I holds T15K, T14K, T15D up to T15DS02 and an older `main`.

| Merge | Commit | First parent | Second parent |
| --- | --- | --- | --- |
| `origin/claude/final-build-t15i` | 2926978b95a7c0311faf119c910e100c7113b6b4 | d52ff4ad22ee2e35aa8b12f71e55f2053393e447 | 33306b705b5a418bcac649cd3251725fd01e1892 |

This report and the repairs are the commit after it, "T16C: repairs after the merge of T15I".
Merge bases: 869ea4c4d (main), 3b1fec3e1 (T15DS02) and 491485be2 (T14K). For main and T15D our side is the newer
one everywhere, so a line of T15I counted as its own only when no merge base has it. After the merge a script
compared those lines, and every line of our side, with the tree: only combined or recounted lines and the parts T15K
removed on purpose (`packages/tax/src/starter.ts` and its tests) differ.

## Conflict files

**autobuild/**

- `SPEC.md`, `PLAN_REVIEW.md`, `plan.json`, `state.json`: ours. T15I's `steps/` files (`NEEDS.md` and `t15i-checks.mjs` too) and the whole of `autobuild/side/` did not enter.
- `kpi.json`, `docs/acceptance/suites.json`: ours. T15K and T15I add no suite and no KPI.
- `FABLE_OWED.md`: ours; it has all of T15I's rows already (T15K and T15I added none of their own).
- `archive/T14N/steps/t14n-checks.mjs` (changed here, deleted there): kept.
- Reports: only `T15KS02.review.md` and `sqlisolationslices.review.md` entered, the two a CONTRACT line names.

**Documents**

- `docs/ARCHITECTURE.md`: ours, with T15K's two `finance` rows before the row of the period locks and T15I's two `invoicing` rows after it; T15K's text about `@erp/tax` without the starter rates merged by itself.
- `docs/BUILD_REPORT.md`: ours, with one sentence of T14K's section as T15K corrected it.
- `docs/DECISIONS.md`: both sides. T15K's section before T15D's, T15I's after it, T16C's last.
- `docs/KPI_LOG.md`: ours, then T15K's five readings.
- `docs/OPEN_QUESTIONS.md`: ours, with question C15-1 (part 15) at the end and in the count (thirty-two).
- `docs/THREAT_MODEL.md`: ours, with T15K's section after T14K's.
- `docs/contracts/tenancy.md` §1.4: ours, with `tenant.tax_vat_checks` (`SELECT, INSERT` only). §1.5: ours (main's newer text on the audit logs).

**Code**

- `finance.ts` in `packages/api-contract/src/contract`, `packages/api-contract/src/schemas`, `packages/server/src/procedures` and `packages/server/test/isolation-inputs`: one file each with T15K's `tax` and `vat` and T15D's `periods`. The handlers share one error mapping and `callContext` of `money.ts`, which T15K exported.
- `contract/index.ts`, `schemas/index.ts`, `procedures/index.ts`: `inventory` and `invoicing`. Git had put `finance` twice into the two index objects without a conflict; the second is gone.
- `packages/config/src/features.ts`, `packages/api-contract/test/contract.test.ts`: `webhooks.core`, `finance.tax`, `finance.periods`, `invoicing.core`, `inventory.core`.
- `packages/config/test/format/field-options.test.ts`: main's list of newer field types and T15I's list of unique fields, each compared exactly.
- `packages/db/src/schema/tenant.ts`, `packages/db/src/tenant-tables.ts`, `packages/db/test/client-role.extras.json`, `packages/db/test/tenant-rows.ts`: union.
- `packages/db/test/tenant-tables.test.ts`: counted from the merged manifest: 62 restore (59 and `tax_entity_settings`, `tax_registrations`, `invoicing_settings`), 61 keep (60 and `tax_vat_checks`), 2 counter, 3 transient, 8 guard. T15I's assertion on `invoicing_settings` stays.
- `packages/server/package.json`, `pnpm-lock.yaml`: union; `pnpm install --frozen-lockfile` accepts the lock file.
- `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts`, `packages/server/test/billing-stage/matrix.test.ts`: union of keys and procedures.
- `packages/server/test/isolation/world.ts`: the warehouse and the tax registration, both ids.
- `packages/server/test/permissions/builder-grants.test.ts`: `datasources.core` and `records.formulas`, both switched on.
- `tools/contract-frozen.json`: ours, then `pnpm contract:record`.

`templates/crm/objects/product.json` is the file of T15IS01a byte for byte (`kind`, `unit`).

## Record lines in docs/DECISIONS.md

- New: one merge line for `docs/contracts/tenancy.md` (6396abad…, merge of 2b06f8be… and 9e5e5e45…).
- Taken unchanged: T15K's and T15I's lines for `tenancy.md`, and pull request 174's for `packages/db/test/contract/sql-isolation.test.ts` (51f04e9b…).
- No older line had to be changed this time.

## Semantic repairs

1. **Audit log** (`packages/server/src/procedures/audit.ts`; permissions, **please judge it**): a holder of `manageMembers` without `customize` could read in `audit.list` and its export what `finance.tax.registrations.list` and `finance.vat.history` refuse them (country, scheme, days and company of a registration; country, company and answer of a VAT check). The detail of the kinds `tax_registration` and `vat_check` is now `{}` for that reader. New case in `packages/server/test/procedures/audit.test.ts`; it fails without the repair. Row "File names, setting values and counts in the log" of `docs/THREAT_MODEL.md` says it.
2. Left as it is, on purpose: rows of `invoicing.settings.set` are shown whole, bank accounts included, because every member reads them in `invoicing.settings.get`; the same case holds that. Rows of `finance.tax.settings.set` were already cut (kind `legal_entity`).
3. `packages/server/src/finance/periods.ts`: the list `PERIOD_AREAS` became the function `periodAreas()`, because T15K's `hardening.test.ts` refuses a list made at load in `src/finance`. It is the form T15D planned in T15DS08. The test is unchanged.
4. `packages/server/test/finance/procedures.test.ts` (**a test of T15K changed**): "exactly the nine procedures" now also pins the three `finance.periods.*` with their feature, grant and effect.
5. Looked at, no change needed: K1's self-test (`part-15.test.ts` and `part-15-invoicing.test.ts` stay green with `membership`, `handoff` and `workspace-host` planted); `legalEntity`, `calendarBusy`, floating promises, limits, outgoing calls, folder rules (typecheck, lint, check and the suites pass); `vitest.config.ts` (a comment and a reason text, no limit).

## Commands

Test database: `erp_test` dropped, `pnpm db:setup` exit 0, `pnpm db:migrate` exit 0 (it migrates `erp_dev`; the test run
migrated `erp_test`). One vitest at a time.

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install` | 0 | |
| `node tools/verify.mjs --only typecheck` | 0 | on the merge and after the repairs |
| `node tools/verify.mjs --only lint` | 0 | on the merge and after the repairs |
| `node tools/verify.mjs --only check` | 0 | on the merge and after the repairs |
| `node tools/checks/frozen.mjs` and `--reviewed` | 0 | 53 files |
| `node tools/checks/e2e-gate.mjs --reviewed` | 0 | 0 exceptions |
| `pnpm test packages/server/` | 0 | 796 files, 26 of them skipped; 14,630 passed, 0 failed, 43 skipped |
| `pnpm test` over every other package, every app and every folder of tools | 0 | 1,395 files, 7 of them skipped; 70,105 passed, 0 failed, 19 skipped |

Passed, of the packages the merge changed: packages/db 3,887, packages/config 1,505, packages/api-contract 102, packages/permissions
14,207, packages/tax 7,123, packages/country-packs 2,196, tools/seed 33. Of the readers of the CRM template and the lists:
packages/records 3,442, packages/server-admin 1,378, packages/builder 452, tools/checks 420. No time-limit failure.

Not run: the browser suites, `pnpm kpi:k1` as a whole, K2 to K7.

## Review file

`autobuild/reports/T16Cmerge2.review.md` is the name for the independent review of this merge. No record line names it: the new line is
a merge line, so `--reviewed` passes without it. When the review changes a frozen file, its line names that report.

## Briefs in autobuild/steps/ (what was seen in passing)

- `WAITS.md` says this branch does not hold T15I, T15K and T14K; it does now. Of the four steps that waited for this merge, T16CS03 can start as soon as the plan allows; T16CS17, T16CS06b and T16CS15 follow it.
- T16CS03: `product` has eight fields and roles that name it (admin all, sales and viewer read). `standard_cost` and the five types change exact lists in `packages/server/test/crm-template.test.ts` ("has its ids, keys, field types and options, and the company its seven fields") and in `packages/config/test/templates/crm-product-upgrade.test.ts` (`1 + 8 + 7` added objects, the one added type `product`, eight fields). The brief says "additions" for the first file; an existing list has to grow.
- The viewer reads products without `unit_price` (T15IS01a); `standard_cost` needs the same decision for `viewer` and `sales`.
- A module in `packages/server/src/finance` may keep no list, map or object made at load (`hardening.test.ts`); no such rule holds for `src/inventory`.
- An audit row whose content only a grant may read needs its kind in `procedures/audit.ts`: `CUSTOMIZE_DETAILS` is the place for a whole detail.
- T15DS08 also plans repair 3; when it is merged the line is the same.
