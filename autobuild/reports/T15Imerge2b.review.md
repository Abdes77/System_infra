VERDICT: CHANGES NEEDED

(Both changes are made in the commit that adds this report: finding 1 by taking over 3afc35b69, finding 2 by removing one group; the audit, finance and permission tests pass, 367. See `docs/DECISIONS.md`, "T15I merge2b repair".)

One change, small and already written on T15K's branch: finding 1. Everything else of merge commit 48cc74012 (T15I, with T15K inside, and T15D 20fa276b6) is joined completely and holds. This judges the joining only, not what each side did on its own. The clause of `docs/contracts/tenancy.md` (section 1.4) is right as merged.

## Findings

1. **Tax rows in the audit log are not hidden from a reader without `customize`.** `packages/server/src/procedures/audit.ts`, `MONEY_SHOWN` (from line 93) and `auditDetails` (from line 235). Weight: medium.
   - Cause: git joined this without a conflict. T15D brought main's `audit.list` and audit export, which show the detail of an object kind they do not know as it is. T15K writes rows of the kinds `tax_registration` and `vat_check`. `finance.tax.registrations.list` and `finance.vat.history` ask for the grant `customize`.
   - Consequence: a role with `manageMembers` but without `customize` gets FORBIDDEN from both procedures, yet reads in the log and its export the legal entity, country, region, scheme and days of each registration, and the country, entity and result of each VAT check. No VAT number, name or address is in these rows. Nothing crosses tenants. `finance.tax` and `audit.log` are both off by default.
   - Proof: T15K's own test for this (`audit.list: tax registrations and VAT checks only customize reads`) fails on the merge at `finance.tax.registration.update: expected { region: null, scheme: 'vat', ... } to deeply equal {}`.
   - Repair: take the code and the test of T15K's commit 3afc35b69 (`packages/server/src/procedures/audit.ts`, `packages/server/test/procedures/audit.test.ts`, its line in `docs/THREAT_MODEL.md`), keeping T15D's `document_render` and T14N's counter rules in the same file. Merge 3 would bring it too, but only if T15K is in `main` by then.
   - `period_lock` and `invoicing_settings` rows need nothing: every member reads the locks and the settings.

2. **Three lines stand twice.** `docs/KPI_LOG.md` lines 1807 to 1809 and 2059 to 2061 are the same `T15D-start` readings (KS2, K3, K6); each parent had them once. Weight: low; a reader counts one measurement twice. Repair: remove one of the two groups.

Not a finding, for the next step: `docs/DECISIONS.md` has no line `- T15I merge2b:` yet. `autobuild/steps/NEEDS.md` puts it after this review, and the next step's `needs` check asks for it.

## What was looked at

- **Both sides' entries.** For all 113 files changed on both sides, the lines of the merge were counted against both parents and the merge base, and each difference outside `autobuild/` was explained: counts and titles that add up, comments joined, or main's newer text of T14K. The sets of names are the union of both sides, none missing and none twice: 116 tenant tables with 117 row factories and helpers, 97 schema exports, 77 feature keys, 12 `finance.*` isolation inputs, 47 exclusions in each of the two test plans, both contract and procedure indexes, the grants in `client-role.extras.json`. `templates/crm` holds this track's product, company fields and roles beside main's attachments field.
- **`autobuild/`.** T15D's step briefs and `t15d-checks.mjs` are left out, as `NEEDS.md` says; nothing in this tree refers to them.
- **`finance.ts`.** T15D's own `callContext` gave way to the one of `money.ts`; both conflict errors reach `CONFLICT` with their reason; all twelve procedures are there.
- **`fingerprint`** in `packages/server/test/isolation/world.ts` reads the tables from the catalog, so it covers every tenant table of both sides.
- **Migrations.** Numbers are unique per folder. Three scratch databases on port 5436: all files at once; the first parent's files, then the rest (1514 and 1515 after 1520); and 1511 to 1515 all after 1520 and 1521. No failure and no retry. The first and third schemas are identical; the second differs only in the place of two inbox columns. With 1515 applied after 1520, and on the fresh database with the same answers, as `erp_client`:
  - an insert or a void in a closed period, an unknown entity, and an insert under REPEATABLE READ are `PERIOD_LOCKED`;
  - a changed amount and a second void are `PAYMENT_CHANGE`;
  - a delete and a move to another tenant are 42501;
  - the move with `set_config` inside the statement, which 1515 closes for T15D's tables, is refused for payments too;
  - an insert on an open day and one void pass.
- **`docs/contracts/tenancy.md`.** Section 1.4 names the exceptions of both sides, and the grants read from the migrated database agree for each table it names, also `SELECT, INSERT` on `audit_log` and `audit_log_v2` (main, migration 1220). The hash b14bc011... is that of the file, and the last CONTRACT line names the right two parents. The 2a line was made a change record because a hash can be a merge parent only once; its text says so, and its review names the file.
- **Feature keys.** `finance.tax`, `finance.periods` and `invoicing.core` are named in no migration, template or seed, and every procedure names a key (check `feature-keys` and `contract.test.ts`).
- **The three facts** are tested where they are named, and each test fails when its fact is broken (below).

## Ran

In a worktree of 48cc74012, on the cluster of port 5436, tests through `t15i-checks.mjs side`. No full verify and no full K1.

- `system-writes.test.ts`, `store-writes.test.ts` and `packages/server/test/finance`: 309 of 313 passed while two other suites ran on the machine; four cases passed their 5 s limit (one in `system-writes`, three in `finance/hardening`). The two files again: 79 of 79 passed.
- Contract, tenant tables, documents, payments, packs, billing matrix, builder grants, field options, restore swap: 508 passed in 26 files.
- Isolation `client-role`, `part-14`, `part-15`, `part-15-invoicing`, `tables`; `packages/db/test/contract`; K2 parts 14 and 15: 2,128 passed in 14 files.
- `isolation/procedures.test.ts` for finance, invoicing, packs and numbering: 75 passed.
- T15K's audit test on the merge: failed (finding 1).
- `tsc` of server, api-contract and db: 0. `pnpm check`: ok. `frozen.mjs` and `frozen.mjs --reviewed`: ok.
- Facts broken, one at a time:
  - `fillEmpty` also on a filled field: 2 `system write` cases fail.
  - The line locked before its document: 3 `document locks` cases fail.
  - `assertPeriodOpen` without `for key share`: 4 `periods race` cases fail.
- Faults of a bad merge, one at a time:
  - `invoicing_payments` out of `tenant-tables.ts`: caught, `tenant-tables.test.ts`.
  - `document_renders` out of `client-role.extras.json`: caught, `client-role.test.ts`.
  - `document_renders` out of section 1.4: caught, the frozen check.
  - `finance.periods.reopen` out of the contract: caught, the server does not load.
  - The key `finance.periods` out of `features.ts`: caught, `contract.test.ts`.
  - The isolation input of `finance.periods.lock`: caught, `isolation/procedures.test.ts`.
  - The import of the tax applier: caught, 17 cases.
  - The row factory of `tax_vat_checks`: caught, 9 cases.
  - The exclusion of `finance.periods` in `packages/server/src/testing.ts`: not caught by the access cases of `periods.test.ts`, the only ones run for it. It concerns the test plan only, not the product.

## Read

- `git show --cc 48cc74012`, and the differences to both parents of the files changed on both sides.
- `packages/api-contract/src/{contract,schemas}/finance.ts`; `packages/server/src/procedures/{finance,audit}.ts`; `packages/server/src/packs/{appliers,apply}.ts`; `packages/server/src/finance/{periods,registrations,tax,vat}.ts`; `packages/server/src/invoicing/settings.ts`; `packages/server/src/testing.ts`.
- `packages/records/src/store/{documents,document-locks}.ts`.
- `packages/db/src/migrate.ts`; tenant migrations 1511, 1515 and 1520; the grants of the other files numbered 14xx and 15xx.
- `packages/server/test/isolation/world.ts`, `packages/server/test/isolation-inputs/finance.ts`, `packages/server/test/finance/procedures.test.ts`, `packages/server/test/procedures/audit.test.ts`, `packages/server/test/billing/support.ts`.
- `docs/contracts/tenancy.md` section 1, `docs/DECISIONS.md` (its end and the CONTRACT lines), `docs/KPI_LOG.md`, `docs/THREAT_MODEL.md`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md` and `docs/RUNBOOK.md` where merged, `tools/checks/frozen.mjs`, `autobuild/steps/NEEDS.md`.
- T15K's commit 3afc35b69.

Open: finding 1, the audit rows of tax registrations and VAT checks are shown without `customize`; take the repair and test of 3afc35b69.
Open: finding 2, three duplicate lines in `docs/KPI_LOG.md`.
