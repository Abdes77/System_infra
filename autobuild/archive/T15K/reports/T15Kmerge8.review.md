VERDICT: APPROVED

Covers merge commit c9743483d19bc8a02f35efbd1a35b136cade5fd0 (parents e4400be43 and main f4948a84c, merge base fccd63fb6). The uncommitted record edits seen in the tree after the timed run are not covered.
## Findings
None.
## What was checked
- **Files:** main changed 18, the track 123, both 4. Every file of one side only equals that side; no file differs that neither side changed.
- **The four shared files:** each line was counted in the base, both parents and the merge. Nothing is lost, doubled or out of order, and no conflict marker is left. The only line of its own is the new "T15K merge" line of `docs/DECISIONS.md`.
- **Manifest:** `records.md` has main's hash (9bfb1564...), `tenancy.md` the track's (8582b69c...); both equal the sha256 of the files.
- **Cursor and list path:** the finance code, `packs/tax.ts` and `procedures/finance.ts` call no record store list and build no cursor. Their lists are own SQL without pages: registrations of one entity, and the newest 50 VAT checks. Entities are read by `@erp/records/entities`, own SQL on `tenant.legal_entities`, which main did not change.
- **Index rule:** it judges tables that have all of tenant_id, id, type_id, owner_id, version and deleted_at. The three tax tables lack type_id, owner_id and deleted_at, so their two indexes without a condition (`tax_registrations_key`, `tax_vat_checks_number_idx`) are outside it. No track migration adds an index to a record table.
- **The last "T15K merge" line is true:** a merge repeated with `git merge-tree` conflicts in exactly the four files named; main's part stands first; f4948a84c is pull request 225; T14K's 235.4 s is in `docs/BUILD_REPORT.md`.
## Plants (each alone, in a worktree of its own, each restored)
| Fault | Red |
| --- | --- |
| manifest entry of `records.md` set back to 12753be6... | yes: `frozen.mjs`, with and without `--reviewed` |
| `list.ts`: the cursor's time read in milliseconds again (`utcText(f.sql)`) | yes, 41 tests: `list-time-paging`, `index-plan-statements`, `list-one-read` |
| extra, `list.ts`: `exactTime` no longer checks a cursor's time | yes, 4 tests: `list-time-paging` only, the old three-decimal cursor |

No plant was missed. The finance and isolation suites were not run against the plants.
## Proved by running
- `frozen.mjs --reviewed`: 54 files, ok. After the timed run, vitest on `index-plan-statements`, `list-time-paging`, `list-one-read` (it holds the index rule), `packages/server/test/finance`, `isolation/part-15` and `isolation/resolved-cache`: 12 files, 273 passed.
## Only read
- The track's migrations and finance code, main's change of the store, the record documents.
## Not run
- Full `pnpm verify`, typecheck, lint, `pnpm check` as a whole, `kpi:*`, browser suites, the permission suites.
