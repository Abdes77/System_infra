# T15D merge 5 (main 8bd90d915): independent review

Reviewed on 25 December 2026 by an agent that did not see the work: commit 79e7935b7 (parents fc2361406 and 8bd90d915, base 2e056ed73) and dbbeb01eb after it.

## Verdict

**Approved, no correction needed.** In the 38 files both sides changed, nothing of either side is lost, doubled or changed in meaning. A file that only one side changed is that side's, except the files the merge gave back to main on purpose and the track's own merge script.

`docs/contracts/records.md` and `docs/contracts/tenancy.md`: **both merged texts are approved.** `docs/contracts/records.md` holds the track's clauses and main's deviation "§6.4 a time in a cursor", each word for word. `docs/contracts/tenancy.md` §1.4 holds the track's five tables and main's `tenant.tax_vat_checks`, each with the rights the migrations give; its other clauses are the same on both sides. Their hashes are those of the manifest and of the two merge lines in `docs/DECISIONS.md`.

## What I looked at

- **Both sides.** A script compared the line counts of each shared file in base, both parents and the result; I read every difference in code, contracts, `docs/DECISIONS.md`, `docs/HOWTO.md` and `docs/THREAT_MODEL.md`. `part-15.test.ts` (isolation and matrix) equals main's, `part-15-documents.test.ts` equals the track's `part-15.test.ts`. The older tenancy line (`f8a7c70f…`) became a change record and says why. `v1.json` differs from main only by the track's `Money` reference; the check `public-api` passes.
- **List query over the document tables.** A scratch test (removed) made 30 invoices (draft, posted, deleted), their lines and 40 more, and compared every page with SQL, with the index on and off: sorted by created, updated, posted and issue time and by number, both directions, pages of 1, 3, 7 and 200; lines by updated time; filters on customer and status; hidden fields (not shown, a sort by one refused, a type without rules refused). All equal. The tax table was listed empty only. The two extra indexes of `rt_invoice` that also hold deleted rows have a condition, so main's rule for record tables holds.
- **New writers and readers of main.** The SQL that main added to product code touches three tenant tables, `tax_entity_settings`, `tax_registrations` and `tax_vat_checks`; nothing new writes records, invoices or period locks.
- **`finance` namespace.** `periods.*` is under `finance.periods`, `tax.*` and `vat.*` under `finance.tax`; the grants are those of each parent. Audit for a reader without `customize`: tax registrations and VAT checks give `{}`; a stored document file is cut as before. Rows of period locks are shown whole: day and reason, which `finance.periods.list` gives every member.
- **Files.** `autobuild/archive/T14N` and `autobuild/CHAIN_C.md` equal main's. Against main only `autobuild/specs/T15D/SPEC.md` is gone (this track's own, archived); against the track only what main itself moved or deleted.

## Tests run

All passed: api-contract, tenant tables, db contract, documents and tenant folders, server finance, audit, packs, money, billing-stage and the whole isolation folder, the matrix files of parts 14 and 15, records documents and list tests, server-admin restore and lifecycle, i18n. `pnpm check`, `pnpm typecheck` and `pnpm lint`: exit 0.

## Faults planted (one at a time, each undone)

| Fault | Result |
| --- | --- |
| `finance.periods.list` under `finance.tax` | red, 4 |
| `finance.periods.reopen` without the grant | red, 2 |
| `finance.tax.registrations.list` open to members | red, 4 |
| audit: `tax_registration` not cut | red, 1 |
| audit: the file of a document not cut | red, 1 |
| `period_locks` as `restore` | red, 2 |
| cursor of a time with milliseconds | red (`list-time-paging.test.ts` and the scratch test) |
| list without `deleted_at is null` | red in the scratch test, the only one run |
| `PeriodConflict` not mapped | red, 4 |
| restore swap without the check of the guard tables | red, 4 |
| no isolation input for `finance.vat.history` | red, 1 |

## Mistakes corrected

None.

## Points for others

1. `autobuild/kpi.json` mixes readings of both parents: K1 and K2 are the track's from before the merge (135 tenant tables), K3 and K6 are main's without this track. The KPI runs on the merged tree must replace them.
2. `docs/design/part-15.md` section 5 (the K1 and K2 cases) and the two tables of files name only `part-15.test.ts`; the track's cases are now in `part-15-documents.test.ts`.
3. `docs/HOWTO.md`, "Add a document table", does not say that every further index of a record table needs a condition; `packages/records/test/list-one-read.test.ts` catches one without.
4. No kept test pages a list of the document tables by a time; main's tests do it on `rt_sample`, through the same code.
5. Comments in `packages/server/src/procedures/finance.ts` (head) and `audit.ts` (`auditDetails`) have ragged line breaks from the join.

## Not read or not run

Each track's own work beyond the places above (`packages/ads`, `packages/intake-docs`, the intake profiles, the tax rules, the document triggers). `docs/KPI_LOG.md`, `docs/BUILD_REPORT.md`, `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md`, `docs/HUMAN_TODO.md`, `autobuild/FABLE_OWED.md` and the locale files: only by the line script. No full `pnpm verify`, no e2e, no KPI run, no browser.
