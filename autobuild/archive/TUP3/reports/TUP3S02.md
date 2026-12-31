STATUS: DONE

# TUP3S02 The table `personal_pages`, the part `pages` and the removal of a page

Built: migration 4730 with its lists, `packages/server/src/personal/pages.ts` (`ownPages`, `forgetPages`, `removeOwnPage`), the part `parts/pages.ts`, the entry in `REMOVALS`, the named omission in the export, two pages for each world's owner, C47-7. No procedure yet.

Verify: exit 0 in 5456 s, covers TUP3S01 and TUP3S02

The whole run: `Test Files 3760 passed | 42 skipped (3802)`, `Tests 172325 passed | 92 skipped (172417)`. It passed the first time; nothing of TUP3S01 needed a repair, and no source file changed after it.

## Done when

1. `pnpm db:migrate` twice -> `migrate: ok, 293 file(s) applied`, exit 0; then `migrate: ok, 0 file(s) applied`, exit 0. `node tools/checks/personal-tables.mjs` (unchanged) -> `personal-tables ok: 8829 files`.
2. The seven named files of `packages/db` and `packages/server` in one `pnpm test` -> `Test Files 7 passed (7)`, `Tests 85 passed (85)`. Afterwards I changed one case of the new table test (below) and small style points; the two new test files then ran three times, `Tests 22 passed (22)` each, and the whole run covers the rest.
3. `pnpm test` of record-version, swap, other-tenants and `packages/server-admin/test/export-delete` -> `Test Files 9 passed (9)`, `Tests 102 passed (102)`. Old cases changed only in their lists and in the seed and removal of a page.
4. `pnpm test:contract packages/db/test/contract packages/server/test/isolation/tables.test.ts packages/server/test/isolation/whole.test.ts` -> `Test Files 9 passed (9)`, `Tests 2226 passed (2226)`.
5. `node tools/verify.mjs --only typecheck` -> `verify: ok in 119.4 s`; `--only lint` -> `verify: ok in 36.6 s`; `--only check` -> `selftest ok: 292 fixtures of 49 checks`, `verify: ok in 135.9 s`.
6. C47-7 stands in `docs/OPEN_QUESTIONS.md` behind C47-6, and line 11 with its count names it. The whole run: the line `Verify:` above.

## Lines asked for

Rule 14: no search, the step is platform-specific (tenant isolation, record of changes, restore). Reused: `ownRows`, `ownColumns`, `markPersonal`, `commitChange`, `NotFoundError` of the record store, `PERSONAL_LIMITS`, `forgetPersonal`, and the forms of `shared_screens` and `personal_users`. No package, no copied file.
Export: `personal_pages` is in `UNEXPORTED_PERSONAL_TABLES`; the manifest names `{ table: 'tenant.personal_pages', column: null }` under `leftOut`, the same before and after the workspace has a page. Case: "holds no page a member made for themselves, and says the same of it for every workspace" in `personal-layer.test.ts` (no entry, no title, no sentinel, no id). A default, not the owner's answer: C47-7.
Restore: kind `restore`; `REMOVALS` has `personal_pages: 'personal.changed'` and reads `{ version }` of the removal's entry. A removed page at version 3 comes back at 4: "a row the product deleted for good comes back above every version it had" (`record-version.test.ts`).
Reached by: deletion of a workspace: "deletes A completely and changes nothing of B" (`export-delete.test.ts`, a row of every catalog table); restore: "KR2: replaces A's restore tables by the snapshot's in one swap, the kept rows stay" (`swap.test.ts`) and "through the admin app and the staff job: a dry run, then a real run" (`other-tenants.test.ts`), both of which fill every table of `TENANT_TABLES` of kind `restore` from its row factory before the point and compare it with the snapshot, and the removed page of `record-version.test.ts`; forgetting a person: "pages part: forgetting takes all 30 pages, those written meanwhile too, and none of a colleague" (`pages-part.test.ts`).

## Planted faults

One at a time, each put back:

| Fault | Red |
| --- | --- |
| `markPersonal` behind the delete | the 20 rounds, and the case of the lock before the page |
| `markPersonal` left out at the start | the case of the lock |
| the tenant alone in the removal | the case of a colleague's page, and the check |
| the tenant alone in `load` | the case of a colleague's pages, and the check |
| the screen in `load` | the case of `load` |
| `forgetPages` without `for update` | three cases, the 20 rounds among them |
| `forgetPages` without `order by id` | the case of the order of the locks |
| the table out of `UNEXPORTED_PERSONAL_TABLES` | the table's list case, and `export-secrets.test.ts` |
| no version in the entry | the removal's case, and `record-version.test.ts` |

With the table out of that list the archive itself still holds no page, because the exporter leaves out every table nobody named; so the two list tests go red, not the archive's case.

During this one case of mine failed that the fault did not touch: "personal_pages indexes" asked the planner for its choice on a nearly empty table, which varied. It now also sets `enable_sort = off`, which leaves only an index that gives the menu's order.

Deviations: (1) I waited for the whole run with quiet foreground waits beside the background one, because a background command cannot wake this session once its turn ends; nothing else ran meanwhile. (2) The whole run was made before this report was written, not after its other parts. (3) Not in the brief: `REMOVALS` goes by the action, and rows `personal.changed` of the sweep and of other changes name no version, so the restore counts them as versions too. A restored page can get a higher number than needed, never a lower one; left so, with a line in `docs/DECISIONS.md`. (4) `MOVE_POLICIES` still does not exist, so there is no entry; a DECISIONS line says `whole` once it does. (5) `docs/ARCHITECTURE.md` is not touched: TUP3S08 has it.

Skipped: none.
