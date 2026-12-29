# T15I merge 8: main 5067f0a71 (T15D S5a, TIMPS1, TIMPVA, TIMPVJ) into 0b64755ca

Merge commit 8ba608aeb (parents 0b64755ca and 5067f0a71; merge base c235e15c7), then 3c83717ae (one import order, found by lint), then the commit of this file and of the line in DECISIONS. All pushed to `claude/final-build-t15i-f-a`. No process of mine is left.

## Conflicts (15 files)
- **DECISIONS, KPI_LOG:** both sides in full; the T15I section stays last in DECISIONS, main's rows stand before ours in KPI_LOG.
- **OPEN_QUESTIONS:** main's new text (what was open on 25 December, what the owner answered on 26 December) with C15I-1 put into the list, so 97 instead of 96. One sentence added: C15I-1 is not among the answers, is open, and its default is built.
- **Main's lines, then ours:** `api-contract/src/contract/index.ts`, `server/src/procedures/index.ts`, `server/src/jobs/index.ts`, `assistant/rules/index.ts`, `restore/record-version.test.ts` (imports), `restore/swap-support.ts` (`VERSIONED`).
- **`en.json`, `ar-XB.json`, assistant `en.json`:** the seven card words of the period locks (main) and the fifteen of invoicing (ours).
- **`lifecycle/export-columns.ts`:** main's `integration_oauth` with `refresh_away_since`, then our two tables.
- **`contract.test.ts`:** main's title and key list (Airtable, Jobber) with the invoicing key after the period lock key.
- **`tenant-tables.test.ts`:** base 60 restore, 5 transient, 7 guard; main adds 5 and 4, we add 1 restore and 1 guard: 66 restore, 72 keep in all (67 in that case), 2 counter, 9 transient, 8 guard.
- kpi.json, suites.json and `not-compared.test.ts` are main's, byte for byte. `pnpm-lock.yaml` from `pnpm install`. `contract:record` had nothing to record; `contract-frozen.json` holds both sides.

Proof of the join: for each of the 33 files both sides changed, every line was counted (ours + main's - base = result). They agree except for the lines joined by hand above and JSON commas.

## Silent repairs (git showed no conflict)
1. `packages/config/src/feature-keys.ts`: main took the keys out of `features.ts` into this list; `invoicing.core` was missing and nothing compiled. Added after `finance.periods`.

Looked for and nothing needed: assistant rows (every `invoicing` procedure has one; main's new rule that a card hides fields the system fills applies to invoices by itself), reactions, permission lists, isolation cases, restore classes and `VERSIONED`, export columns, settings docs, migration numbers (main 1517, 1518, 3744, 4000 to 4006; ours 1520, 1521). `invoicing.recalc` has `account: 'records'`.

## T15D's retention of posted documents: where it lives (whole, main's files unchanged)
- `packages/server-admin/src/lifecycle/documents.ts`: writes documents, their child rows and stored files to the ops store before anything of the account is removed, compares, counts. It goes by the registry `TYPED_TABLES`, so invoices, credit notes, lines and tax rows are in it without a line of ours.
- `lifecycle/retained.ts` (writer; `RETAINED_ON_DELETION` for plain tables, empty today), `lifecycle/delete.ts` (the phase), `lifecycle/tar.ts`, `lifecycle/posted-asks.ts`, `restore/outside.ts`.
- `platform/1517_retained_documents.sql` (kinds `documents`, `documentfiles`; `counted_from`), `tenant/1518_rt_invoice_posted_idx.sql`.
- `packages/records/src/store/document-state.ts`: `countPostedDocuments`, `anyPostedDocuments`.
- Tests: `packages/server-admin/test/lifecycle/{documents,delete,store}.test.ts`.
- **For T15IS17:** `invoicing_payments` is not kept. `RETAINED_ON_DELETION` is the place, and its kind needs a migration that widens the check of 1517. `node autobuild/steps/t15i-checks.mjs retention` says so today (exit 1, expected), and that the DECISIONS line for T12I is missing.

## Tests changed
Only the counts, titles and lists named under Conflicts. No case left out, no limit raised.

## Checks
typecheck 57 of 57; lint exit 0 (first run: one import order, repaired); `pnpm check` exit 0 (45 checks, 243 fixtures; on 8ba608aeb and on the final tree); frozen ok, 54 files; `db:migrate` applied 10 files to erp_dev and 10 to erp_test.

## Tests (vitest, port 5432, one run at a time)
| Group | Passed | Red |
|---|---|---|
| api-contract, config, i18n, templates, db tenant-tables and migrate | 2,248 | none |
| server invoicing, finance, billing-stage, crm-invoice-reach | 825, 1 skipped | none |
| server assistant | 1,469 | none |
| server isolation | 4,557 | none |
| server-admin restore, lifecycle, export-delete | 689 of 692, then 692 of 692 | 3 in `swap.test.ts`, first run only; see below |
| permissions, db contract, tenant, intake and invoicing tables, records documents, index plan | 22,821 | none |
| server procedures, jobs, export, settings-module, shell, billing, request-path, inbox KPIs | 2,331 | none |
| server intake, server-admin fleet and totals, tools tenant-restore, bundle, db | 5,945 | none |
| server-admin crm-upgrade | 10 | none |

**The one red, main's own and not repaired:** `packages/server-admin/test/restore/swap.test.ts` (same bytes as main), the case "paid by a transaction that locks a second one": "the first invoice is still stored before the second one". The helper `storeFirstLast` rewrites the first invoice ten times and expects it to land behind the second one. When its page has room and the second invoice lies on a later page, all ten versions stay on the early page; I showed that placement on a temporary table. It hangs on what other test files left in the shared `rt_invoice`. I did not look at the page layout of the failing run itself. The other two reds follow from it: the case leaves its run open (`run_open`, a filled stage). Afterwards the file passed twice alone and once in its whole group. A repair would be a loop that goes on until the row has moved past the second one's page; that is for the owner of the file.

## Unproven
- Full verify, K1 to K7, browser suites, split, legacy and replica variants.
- The rest of server, server-admin, records, and blocks, builder, runtime, ui, apps: typecheck, lint and check only.
- Migration from an empty database, `pnpm seed`.
- The waiting drafts in `autobuild/side` were not tried on this head.
- Whether an import of the new intake can aim at invoices, and what it then does, was not examined.

## For the independent reviewer
1. OPEN_QUESTIONS: the sentence that C15I-1 is still open. The owner's answers of 26 December do not name it.
2. The deletion of an account keeps invoices but not their payments until T15IS17: an account with payments must not be deleted by hand on this head without knowing that.
3. A deletion compares the sum of the versions of the posted documents. `invoicing.recalc`, credit notes and later payments raise versions; is every such write stopped once an account is closed, so that the three passes suffice?
4. `feature-keys.ts`: `invoicing.core` is not staff-only, so a customer may read that it exists, as with `finance.periods`.
5. The flaky case above: is the cause as described?
