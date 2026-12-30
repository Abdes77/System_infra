approved: neither side lost anything, and no code has to change; no open finding above low

# T16C · Review of merge 6 (93363197a5: a29ee27f94 and main 5656e4d24a, base 79c123d8e2), 30 December 2026

Reviewed by a reader who did not see the merge being made. Nothing was changed but this file. Entries taken out for a try were put back; `git status` was clean afterwards.

## Findings

1. **Low, open, main's own: the count baseline does not know every case of main.** `tools/test/count-baseline.json` has no entry for `packages/server/test/portal/links.test.ts` (28 cases),
   `portal/links-data.test.ts` (16) and `settings-module/catalog.test.ts` (2), and too few for `background/lifecycle-sweep.test.ts` (4 of 6) and `packages/server-admin/test/plans/plans.test.ts` (13 of 14).
   The merge report says this openly (73 files). Main has to write its baseline anew; nothing for this track to do.
2. **Low, open, not from the merge: no test I ran notices when stock keys are left on in the test workspaces.** Without `!key.startsWith('inventory.')` in `packages/server/src/testing.ts` (line 176),
   `packages/server/test/procedures/inventory.test.ts` still passes (6 of 6); other files were not tried. This is a list for tests: no plan, seed or migration of the product names `inventory.core` or `invoicing.core`, so both start off.

## The points asked

- **Nothing lost.** Compared by script over the trees of base, both parents and merge: every file only one side changed, or both changed alike, is that side's, deletions and renames included. The only extra file is the merge report.
  32 files differ between both sides. In 31, every line added and removed by either side is there; the exceptions are the joined lines (two titles, commas, the end of a condition), and `export-delete.test.ts`, which is main's and holds the track's earlier pick.
  The 32nd, the baseline, was compared entry by entry: 43 entries differ from main's, all of files the track changed or whose cases its tables and procedures make; none of the track's is lost; 3,439 files, 150,272 tests, 89 skipped are the right sums.
- **Catalogues.** `en` and `ar-XB` 7,131 keys each, the assistant's 477: none lost, none doubled, none changed by both sides.
- **Tenant isolation.** `tenant-tables.ts`, the extras, `export-columns.ts`, `versions.ts`, `isolation-inputs/types.ts` and `world.ts` are main's plus the track's entries. Main's two new tables have their entries too.
- **Feature keys.** `automations.*`, then `invoicing.core`, `inventory.core`, in the same order in the three lists.
- **Frozen contracts.** Main changed `permissions.md` and `packages/config/test/contract/helpers.ts`, the track `records.md` and `tenancy.md`; no text was combined. The last CONTRACT line of each names the hash in the manifest. `docs/DECISIONS.md` begins with main's whole text, byte for byte.
- **Migrations.** 277, 283 and 291 files, as reported; no two of one kind share a name. `1605` widens a check only `1517` also sets; main's new migrations name no table of the track.
- **Run files.** `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` are the track's; `ab.mjs` is main's; the archive and `autobuild/specs` are main's.
- **Main's newer rules.** `neutral-words` and `automations-registered` pass, with all others.

## Taken out, one at a time

| Taken out | What failed |
| --- | --- |
| `inventory_warehouses` in `tenant-tables.ts` | `tenant-tables.test.ts`, 2 |
| its right in `client-role.extras.json` | `db/test/contract/client-role.test.ts`, 1 |
| its export column `allow_negative` | `export-secrets.test.ts`, 2 |
| main's left-out `portal_links.token_hash` | `export-secrets.test.ts`, 2 |
| `invoicing_settings` in `versions.ts` | `record-version.test.ts`, 3 |
| `inventory.core` in `feature-keys.ts` | `tsc` of `packages/config`; not the check `feature-keys` nor `contract.test.ts` |
| `inventory.core` in `features.ts` | the check `feature-keys`; `contract.test.ts`, 2 |
| `stock`, then `automations`, in `.dependency-cruiser.cjs` (server) | the check `imports`, each time |
| the isolation input of `inventory.warehouses.list` | `isolation/procedures.test.ts`, 1 |
| `./inventory.ts` in the assistant's rules | `assistant/rules.test.ts`, 2 |
| `inventory.` in the filter of `testing.ts` | nothing (finding 2) |

## What I ran

| Command | Result |
| --- | --- |
| `node tools/checks/run.mjs` (48 checks and their selftest) | 0 |
| `tsc --noEmit` in `packages/server`, `packages/server-admin` | 0 each |
| 28 test files where main's work meets the track's (template, upgrades, public links, assistant, seed, lifecycle, catalogue, device), not in the merge report's folders or only counted there | 482 passed, 4 failed on time |
| `packages/server/test/portal/links-data.test.ts` again, by itself | 16 passed |
| `tenant-tables`, isolation `part-15-invoicing`, `part-16`, `automations`, `client-role`, `record-version`, `stock-ledger`, `export`, on the restored tree | 68 passed |

The four, all in `links-data.test.ts` (main's), went over their limit of 5 s: "a link's configuration holds its page only" (9.9 s), "a link's configuration and a session's never mix" (5.9 s),
"a list and a figure that name a view are no block of a link, and nothing tells of the view" (6.7 s), "a tab of a feature that is off, or that no portal knows, is not told of" (12.2 s).

**Memory.** At 09:09:13 UTC, while my 28 files ran beside the other work, the shared memory limit was reached and the kernel ended a `tsc` in `/home/user/t16c-draft`: its `typecheck` failed at `@erp/client` with 137.
That is no error of the draft's code; the typecheck has to be run again there. The verify in `/home/user/t16c-verify` was still running; times it measured around then may be off.

## Not run, and claims not repeated

`pnpm verify`, browser suites, `lint`, `typecheck` of the other packages, the three migration runs with `pg_dump`, the whole folders of the merge report and its account of the 19 failures, and whether the open steps' patches apply.

## What I read

`CLAUDE.md`, `T16C-merge-6.md`, `T16Cmerge5.review.md`, `WAITS.md` (the section on a merge), the whole combined diff of the code, the differences of the files both sides changed (the long documents by script),
migrations `1605`, `2001`, `5989`, and of main's changes the lists of new files, checks, tables, export columns and the seed. Main's own code was not reviewed.
