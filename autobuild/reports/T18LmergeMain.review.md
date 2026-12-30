# Review: T18L, merge of main at 4117a9995

Independent review of merge 977bd3267, and of fb9354462 (T18LS07b merged in). The reviewer did not make the merge.

**Verdict: the merged product code is right; no product file was changed by this review.** Nine test files were wrong after the merge, two were weaker than they should be, and one new behaviour had no test. All are repaired; the repairs of part two are in the working tree, not committed. One gap (finding 1) must be closed before the first posting, T18LS09. A full `pnpm verify` on this tree is still to come.

## Findings

1. **Medium, open.** Kept journal lines hold only `account_id`. The chart (`rt_ledger_account`: number, name) is not kept when an account is deleted, so the kept books cannot be read. `docs/design/part-18.md` gives this to T18L; no brief has it. Needs `rt_ledger_account` in `RETAINED_ON_DELETION`, a platform migration widening `retained_archives_kind_check`, and a test (HOWTO, "Keep a table after deletion"). No code posts an entry yet.
2. **Medium, repaired.** "A posted journal entry counts as a posted document at a deletion" had no test. New in `server-admin/test/lifecycle/line.test.ts`, 4 cases: a posted or reversed entry ends an automatic deletion; a draft and another tenant's entry hold nothing off; staff's deletion keeps the entries with their lines. Helper `plantEntry` in `delete-support.ts`.
3. **Medium, repaired** (part one). `isolation/part-14.test.ts` took main's `tax` applier out of cases 15 and 16. Only `chart` is left out now.
4. **Medium, repaired.** `db/test/ledger/journal.test.ts` called `exportTenant`, which main removed. Typecheck does not read `packages/db/test`, and part one missed it. The export part is now a case of `server-admin/test/lifecycle/export.test.ts` on main's export runner (all five ledger tables); restore and purge stay in the old case, retitled.
5. **Medium, repaired.** `server/test/assistant/grounds.test.ts` (main) read records from the one record table only and refused any other. It now also reads the tables of the ledger types, and asks that the installed accounts are among them.
6. **Low, repaired.** `crm-upgrade-today.test.ts` and `crm-upgrade-quote-lines.test.ts`: the CRM template now has over 200 objects, the most one `templates.draftApply` takes. They send it in parts, as the seed and `crm-panels-upgrade.test.ts` do. The limit is unchanged.
7. **Low, repaired.** Exact lists that did not know the other side:
   - `records/test/owner/callers.test.ts`: migrations 1800 and 1802 declare `owner_id`, as 1512 does.
   - `records/test/documents/system-read.test.ts`: `writeSystemRows` added; the search for `systemReader` skips comment lines, because `store-totals.ts` only names it in one.
   - `tools/seed/template-intake.test.ts`: the two `legal_entity` fields of the ledger are no import targets (DECISIONS, TIMPS1S07); exactly these two.
   - `server/test/ledger/accounts.test.ts`: an apply answers `tax` too.
8. **Low, repaired.** `records/test/ledger/system-writes.test.ts` made `kind` a person's column without its default. Main keeps defaults in the registry, so the fixture names it.
9. **Low, repaired** (part one). `tools/seed/inbox-demo.test.ts` would have passed with a type left out by mistake; the list is exact now.
10. **Low, main's, not repaired.** `server-admin/test/trials/lock-order.test.ts`, "a staff change that waits ... an extension, a saved subscription", failed once in five runs (422 instead of 200). By reading: when the subscription is saved before the extension reads the billing state, the tenant has no trial left (`no_trial`). The test and `server-admin/src/procedures/trials.ts` are main's to the byte. Not reproduced on main itself.
11. **Low, no change.** A tenant without the ledger types shows its pack as `outdated` for good; invoicing is not blocked. `intake-setup/ops.ts` (main) has its own option id pattern without dots; it only tests ids of new options.

## Questions of the task

- **`savedEvents`:** no evasion. `assistant-actions` is for files that read record events; `accounts.ts` only emits and is still scanned. Main's other emitters are in `packages/records/src/store` too.
- **Deletion:** right by REQUIREMENTS section 9. Staff are asked and not blocked, an automatic deletion is cancelled, drafts do not count, `lifecycle.auto_delete` stays off.
- **`withDefaults` for `clearedToDefaults`:** the same for the two columns concerned, `sru_code` and `active`; `triggers.test.ts` holds the registry to the catalog.
- **`frozen.mjs --reviewed`:** passes now. The 11 old merge lines failed on main as well while the clone was shallow; the history is complete now.
- **fb9354462, `permissions/test/matrix/part-14.test.ts`:** right. The kept side names every event in order, `finance.tax.changed` included, and still asks for more than 0 accounts; the other side counted one event too few.
- **`tools/test/count-baseline.json`:** left as it is. HOWTO asks for no new one: new tests are only listed. `--compare` will name six of main's titles as missing, each a retitled case: in `api-contract/test/contract.test.ts`, `config/test/templates/templates.test.ts`, `db/test/tenant-tables.test.ts`, `permissions/test/contract/system-importers.test.ts`, `records/test/documents/registry.test.ts` and `tools/seed/inbox-demo.test.ts`. The list was made by comparing titles in the files, not by running `--compare`.

## What ran

Each group through `t18l-checks.mjs alone`; failures are those above, before their repair.

- config, api-contract, permissions, records (documents, ledger, model), seed: 22,467 passed, 5 failed.
- server (ledger, packs, finance, money, intake, csv, record-jobs), db (ledger, documents, tenant, contract), server-admin (lifecycle, restore, templates): 10,278 passed, 2 failed.
- server (isolation whole, procedures, permissions, export), records whole: 10,835 passed, 1 failed.
- server-admin, db, jobs, apps/worker, apps/admin: 9,033 passed, 1 failed, 2 files stopped in their set-up.
- the rest of server, tools and the other node packages: 29,804 passed, 1 file stopped in its set-up.
- apps and the browser packages: 70,148 passed.
- After the repairs, every changed test file, `isolation/part-14.test.ts` and `tools/seed`: 822 passed. `grounds.test.ts` with `lock-order.test.ts`: 119 passed.
- `pnpm lint` 0; `pnpm typecheck` 57 of 57; the single checks 0. Not run: `deploy-build`, `selftest`, `pnpm verify`, `pnpm test:split`, the browser suites.

Planted faults, each red and taken out: `rt_ledger_entry` out of the restore manifest (2 failed); `posted_at` out of the export columns (3); the journal left out of what a deletion keeps (1) and of what it counts (2); the ledger settings read with another tenant's id (35); the default of `active` out of the registry (2).

## Read

The merge against both parents with `--remerge-diff`, every conflicted file, migrations 1800 to 1805, the deletion, restore and export code, the store's document writes, the three contracts, and the changed tests.
