# T15I merge 6: main 67c333883 into 28effdfd3

Commit: 69095828b246729ad6bd57476fe2f453362ef9b4, parents 28effdfd3 and 67c333883, detached in `scratchpad/m6`, not pushed. Merge base: dc560ea14. 65 files were changed by both sides, 26 conflicted.

## Conflicts and how each was joined
- Run files (plan, state, SPEC, PLAN_REVIEW, steps, side, handoff/T15I, our reports): equal 28effdfd3. T15D's archive stays; every other archive equals main.
- FABLE_OWED: both sides. Our T15IS06 row moved up beside the T15IS14 row, inside a table (main's new lines at the end are a list).
- ARCHITECTURE, BUILD_REPORT, DECISIONS, KPI_LOG, RUNBOOK, THREAT_MODEL: main's text, then ours. A line count over both sides finds nothing lost or doubled. In the procedure table the old `signin` row (policyGet, policySet) gave way to main's two rows. Security line: `findings.mjs` had nothing to change.
- OPEN_QUESTIONS: ninety-seven open (main's C11F-1 and our C15I-1).
- kpi.json, suites.json: main's.
- features.ts, contract.test.ts: finance.periods, invoicing.core, then assistant.voice, intake.monday.
- schema/tenant.ts, tenant-tables, tenant-rows: both. The manifest test now counts 61 restore, 71 keep, 2 counter, 5 transient, 8 guard.
- records `index.ts`, `store/history.ts`: both.
- `store/links.ts`: main's `cascade` line (`target.cascade`), T15D's rest of `planOf`, which prunes for both. Main's early prune block is gone: the block at the end does the same.
- `restore/swap.ts`: main's form, with T15D's `lockedGuardPrints` before and `guardTableRewound` after the rows are replaced. Main's `guardsChanged` (live against snapshot, under the lock) stands before both. The rewound check runs before main's `keepDeleted`. This is how T15D's hand-over says it.
- `record-version.test.ts`, `swap-support.ts`: both cases in one restore.
- `jobs/index.ts`, `billing-stage/matrix.test.ts`, `owner/callers.test.ts`: both.
- pnpm-lock.yaml: merged, `pnpm install` changed nothing (one entry more than main: `@erp/ledger`).
- Frozen contracts: the four documents merged without a conflict; four new merge lines by `record.mjs`. Four older merge lines of T15D's (configuration f3148995, 5f679dee; records e257a7f4; tenancy 936b80cc) became change records, because main's merge lines already use one of their parents. They name `autobuild/reports/T15Imerge6.review.md`.

## New rules of main met by our code
- `invoicing.recalc`: `account: 'records'`. It only keeps the derived amounts of a draft true, as the formula jobs do; it neither posts, sends nor asks VIES. As `waits` its event would stay open in the outbox as long as the account is shut. `recalc.test.ts` asserts it. T15D defines no job of its own.
- `export-columns.ts`: every column of document_renders, invoicing_payments, invoicing_settings, period_locks, rt_invoice, rt_invoice_line, rt_invoice_tax. I found no secret and no staff id among them.
- Limit of 0: our code reads no stored limit with a default of its own.

## Silent repairs (git showed no conflict)
1. `crm-upgrade-quote-lines.test.ts` and `crm-upgrade-today.test.ts` (new in main) sent the whole CRM in one `draftApply`. With our invoice types it has 253 objects, more than `DRAFT_OPS_MAX`. They now send it in parts, as our `crm-upgrade.test.ts` does. No assertion changed.
2. A comment in `swap.ts` says why both guard comparisons stand.

## Checks
- typecheck and lint: exit 0 after the last change of code. frozen: ok.
- `pnpm check`: red only in `deploy-build`. The program it starts gets no NODE_OPTIONS and goes to port 5432, where its scratch database is not. With `.env.test` pointing at 5439 for the time of the run, the whole check passed (exit 0). That change is not in the commit.
- `packages/db/test/snapshot.test.ts` failed for the same reason (it starts pg_restore), and passed 12 of 12 with the same `.env.test`. The groups after `records` ran, or may have run, with it too.
- `frozen --reviewed`: complains only that `T15Imerge6.review.md` and `T15IS06.review.md` do not exist yet.
- Migrations: erp_test as before the merge took 31 files. A database from empty took 251. The schema dumps are equal but for the place of the column `started_by_staff` in `tenant.imports`.
- `pnpm seed` on dev: exit 0. `ab.mjs validate`: no error, its old warning.

## Tests (vitest, 2 workers, one run at a time). No time-outs.
| Group | Passed | Red, then |
|---|---|---|
| server invoicing, jobs, export; api-contract; db tenant-tables | 777 | none |
| db | 4,768 | snapshot.test.ts: port, see above; then green |
| records | 4,294, 4 skipped | none |
| config, jobs | 2,099, 3 skipped | none |
| permissions | 20,549 | none |
| server finance, crm-template, crm-quote-lines, crm-invoice-reach, invoicing/recalc | 364 | none |
| server isolation | 4,332 | none |
| server billing, billing-stage, record-jobs | 676 | none |
| server procedures, permissions | 1,629 | none |
| server-admin restore | 235 | none |
| server-admin lifecycle, export-delete, crm-upgrade* | 337 | the 2 files of repair 1; run again with crm-panels-upgrade: 13 of 13 |
| tools/seed, db snapshot | 428 | none |
| extra: i18n, client import-reasons, server-admin templates, contract, intake-profiles; server contract, totals, webhooks, comments, background, csv, portal, packs, tenant-payments; tools/documents, country-packs, tax, ledger, einvoice | 12,663 | none |

The merge adds no skip of ours. I did not look up which tests of records and config are the skipped ones.

## Unproven
- Full verify, K1 to K7, browser suites, split, legacy and replica variants. kpi.json holds main's readings.
- The rest of packages/server and server-admin, blocks, builder, runtime, ui, apps: typecheck, lint and check only.
- Only comments (`swap.ts`), test code (repair 1) and docs changed after the groups that cover them ran; restore was not run again after the comment.
- No test runs `invoicing.recalc` for a shut account; the runner's rule is main's and has main's tests.
- No test runs a real archive with invoice rows in it; the column lists are compared with the catalog only.

## Drafts, in order, on the merge commit (then put back; the tree is clean at the commit)
| Draft | On the merge commit | On 28effdfd3 already |
|---|---|---|
| 07 | FABLE_OWED.md | clean |
| 09 | FABLE_OWED.md, invoicing/post.ts | post.ts |
| 10 | FABLE_OWED.md, contracts/permissions.md, billing-stage/matrix.test.ts, contract-frozen.json | permissions.md, contract-frozen.json |
| 13, 15 | clean | clean |
| 12 | FABLE_OWED.md | clean |

So this merge adds only the owed rows and matrix.test.ts (the list of reads). At a conflict the marked file was staged as it was, so the next draft could be tried. "Clean" is git's word; nothing was compiled. No draft tried defines a job, a table or a column.

## For the independent reviewer
1. Money: `restore/swap.ts`. Order under the lock: `guardsChanged`, main's access review, `lockBeforeSwap`, `lockedGuardPrints`, swap, `guardTableRewound`, `keepDeleted`. Is an invoice or payment written in between always seen?
2. Money: `planOf` in `store/links.ts` with `target.cascade` for drafts and their lines (a line not in the list is emptied, but its document field never is).
3. Permissions: `account: 'records'` lets the job write drafts as the system in a read-only or shut account.
4. Privacy: the archive now carries buyers' names and addresses, bank accounts of the settings and payment notes to the customer.
5. Permissions: main's rule "lines follow the parent" (F3, `via` with `action: 'update'`) is not on our invoice lines. By reading, `sales` may change every draft invoice, so nothing is wider than the invoice itself; a role that may change only its own invoices would need it.
6. The four change records in DECISIONS (T15D's old merge lines): text only, hashes unchanged.
7. Not part of this merge, but opened by it: step S4 of chain F (`mayDelete` asks `countPostedDocuments`) is not built. Until it is, `lifecycle.auto_delete` must stay off.
8. Main's new builder rule 17 (blocks first) applies to our screens; the briefs were not checked against it.
