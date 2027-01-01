VERDICT: CHANGES NEEDED

Reviewed: a1d95b4d99 (merge 16; parents d840a2f1b3 = T15I, 2efc83bb8f = main; merge base ebb138158a) and 2db1d1d5e3 (tenant migration 3816). By reading and short static checks; no database test, type check or server was run.

One line is wrong in the committed text, and its repair already lies uncommitted in the working tree. Everything else is approved. Once that line is committed as it stands there (with this report), the verdict is APPROVED and no second look is needed.

## Findings

1. NEEDED (blocks `pnpm check`, no effect on the product). `docs/DECISIONS.md:19938` as committed in 2db1d1d5e3: the CONTRACT record writes the review path in backticks. `tools/checks/frozen.mjs:26` takes only the bare path, so the check fails on a copy of the commit: "line 19938: the review is not autobuild/reports/<letters and digits>.review.md". In the working tree the backticks are gone and `frozen` is ok. So "all static checks ok" holds for the working tree, not for the commit. Repair: commit that line.
2. LOW. `docs/THREAT_MODEL.md:1883-1884`: the list of guarded tables in "A restore of a tenant is refused while its guarded rows differ" does not name `invoicing_payments`. The sentence already says "was paid", so only the list is short. Add the name.
3. LOW. No test takes a whole restore run through the swap with a payment in the workspace. The parts are covered: the rule and the two functions (`packages/db/test/restore/rule.test.ts`, `packages/db/test/invoicing-payments-table.test.ts`), the two guards (`packages/server-admin/test/restore/guard-payments.test.ts`), and a whole run with an invoice (`swap.test.ts`). In `swap.test.ts:143` `NEVER_WRITTEN` names only `storage_state`; the other compared tables fit its expectation only while both counts are zero. Not needed now.
4. LOW. The merge commit alone cannot restore any workspace: the rule of 3815 answers `refuse` for the payments. The second commit repairs it. Never release or bisect to a1d95b4d99 by itself.

## The merge

- Lines: for the 45 files both sides changed, every added line of either side was looked for in the result by script. What is missing is only what was rewritten on purpose (joined counts, titles, commas, hashes, older readings). Files changed by one side only equal that side. No conflict marker is left.
- `docs/ARCHITECTURE.md`, `BUILD_REPORT.md`, `DECISIONS.md`, `KPI_LOG.md`, `RUNBOOK.md`, `autobuild/FINDINGS.md`: both sides whole. `docs/OPEN_QUESTIONS.md`: 100 questions at the base, one added by each side in the count, 102 now; C15I-1, C15I-2 and C36-1 are all there.
- Catalogues (`packages/i18n/locales/en.json`, `ar-XB.json`, `packages/server/src/assistant/locales/en.json`): compared key by key; each value is that of the side that changed it, and no key was changed by both.
- Feature keys: `invoicing.core`, `blocks.general` and `inbox.ai.leads` are in the list, the descriptions and the title of the contract test. The first two are left out of the test features and plan features, as each side had it.
- Table counts: the manifest has 69 `restore`, 81 `keep`, 2 `counter`, 9 `transient`, 8 `guard`; the test says the same.
- Contract hashes: `permissions.md` and `records.md` are the track's (main did not change them). `tenancy.md` is a real merge, and its merge line names the hashes of both parents and the result rightly.
- `docs/acceptance/suites.json`: for each of the 11 entries that differ the later reading was taken (nine of the track, `kpi:k3` and `kpi:k7` of main). By that rule `kpi:k1` stays `fail` (the track's, 19:33) although main's of 17:29 passed.
- `autobuild/kpi.json`: K1 to K6 are main's, as announced. They do not describe this tree until read anew; the new K2 is already in the working tree.

## Both sides together, without a conflict

- Restore: main's rule refused the payments table; that is the subject of the second commit. No other table of the track is affected: `invoicing_settings` is of kind `restore`, no right is taken from `erp_admin` there, so the rule answers `replace`; its empty form in `versions.ts` stands.
- Main's `guardTableRewound` takes zero for both counts as "not written" and still compares the rows, so it fits a compared payments table. The rows can be locked, since `erp_admin` may update there.
- Deletion: main's new `promotePending`, `over` and `holder` of `retained.ts` leave the entry `payments` whole. The deletion passes no holder, and the holder is optional.
- Archive: main's new look and clean-up read only `kind = 'audit'` and `source = 'archive'`, so files of payments are never taken for those of a month. Main has no new platform migration, so the list of kinds in 4175 is complete.
- Merging leads: it writes lead and conversation records through the store and never deletes one. No invoice type points at a lead, so no posted document is touched.
- `packages/records/src/store/rights.ts`: main's `mayAllLinked` and shared helpers and the track's `expectedVersion` do not touch each other. `mayWrite` keeps its meaning.
- Jobs: main's lead jobs are not `gated`; the track's gate leaves them as they were.
- CRM template: main changed `lead`, the track `company`, the invoice types, `product` and the roles. The delete rules of both are in `field-options.test.ts`.
- `blocks-first` counts `invoicing_settings` with a reason. Migration numbers do not collide.

## Migration 3816

- Without comments it differs from 3815 in one line: `invoicing_payments` in the list at `compare`. `create or replace` with the same signature keeps owner and grants; volatility, search path and invoker rights are the same.
- `compare` is right. `refuse` would fail every restore, because every run stages the `guard` tables. `replace` would let the functions, which run as the owner the guards let pass, write what the trigger and the missing right refuse to `erp_admin`. `compare` loses nothing: a run goes on only when the rows are equal. `docs/HOWTO.md` (kind `guard`) asks for exactly this.
- Previous release still running: it does not know the table and never names it to the functions, so its calls get the same answers as before. A payment also changes its invoice, which that release does compare. Between 1520 and 3816 a run that names the table is refused and nothing is written.
- `packages/db/src/restore.ts` needs no change; its comment gives `storage_state` as the example of a compared table.

## Tests and documents of the second commit

- `packages/db/test/invoicing-payments-table.test.ts`: with one row changed and one gone the swap is refused by name and the rows stay; with equal rows it goes on, counts zero for both and leaves them; the client role is refused as before, in a locked month too; the purge empties the table. The old expectation (the swap writes payments back) was the very thing the rule now forbids, so nothing that should hold is lost. A payment added or voided since is covered by `guard-payments.test.ts`.
- `packages/server-admin/test/lifecycle/payments.test.ts:86-89`: the stand-in passes all arguments on and hands the key to the seam. Right: without the length and the raw size the store would refuse the finished file.
- `rule.test.ts` works out what each table should get from the manifest, the privileges and the triggers, not from the function; adding the name to `COMPARED` weakens nothing.
- `docs/contracts/tenancy.md` §2.5 is true: `invoicing_payments` is never changed by the functions, and a swap is refused when the staged rows of one of the five document tables differ. The hash 6ef9f72d... in the record and in `tools/contract-frozen.json` is that of the file. Clause and reason of the record are true; only its form is wrong (finding 1).

## Not checked

- No test was run; the builder's 5,720 tests cover `packages/db`, the restore, the payments and one isolation file. The whole `pnpm verify`, the type check of the other packages (the merge touches server, config, intake, runtime, blocks and i18n), the slow tests and the browser suites are still to be run on the final commit.
- Main's own new code (inbox leads, module registry, reporting) was read only where it meets invoicing.
- The static checks were run on the working tree. `tools/checks/deploy-build.mjs`, which builds the deployed functions, was among them and ran for some minutes beside the measurement on this machine: repeat a time reading (K3, K4, K6) taken then if it looks slow.
