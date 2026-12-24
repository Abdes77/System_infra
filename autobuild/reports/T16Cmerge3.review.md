# T16C · Review of the merge of T15D's steps 8 and 9 (merge 33d9f042e, repair b25476144)

No changes needed. The merge is sound; no product file and no test was changed by this review.
The full `pnpm verify` did not end green: `exit 1` at `pnpm test`, one failed test of 84,915, a lock timeout that is not of this merge (finding 1).

Changed frozen files:

- `docs/contracts/records.md`
- `docs/contracts/configuration.md`

## Findings

1. **Verify: exit 1 (chance failure, not on the given list).** Typecheck, lint and check passed. In `pnpm test` 84,852 passed, 62 were skipped, 1 failed:
   `packages/db/test/feed-roles.test.ts`, "feed.expire() as erp_client keeps today and the 13 days before ...", `canceling statement due to lock timeout` (55P03).
   `feed.expire()` truncates parts that every test file of the run shares. The merge changes nothing under `packages/db`. Alone: 10 of 10 passed.
   `docs/DECISIONS.md` records the same refusal of `feed.expire` for `definer-temp-types.test.ts` (T12DS07a) and a retry for it and `changes.test.ts` (K1);
   `feed-roles.test.ts` has no such retry. Its owner can add it. The whole verify was not run a second time, so there is no green full run of this tree.
2. **Nothing lost.** Eleven files changed on both sides. Counted line by line against the merge base, `records.md` and `computed.ts` hold exactly both sides.
   `DECISIONS.md` holds both sides, the merge's record line and one note. `system.ts` differs only in its head comment, which joins both texts; all exports of both sides are there.
   `periods.ts` has the same change on both sides. In `contract-frozen.json` only the hash of `records.md` is new.
   `state.json` and `steps/T15DS09` to `T15DS12` are T16C's on purpose, as the merger's report says: they are T15D's own build files.
   Of the files changed on one side only, one differs from that side: `packages/api-contract/openapi/v1.json`, the generated file of the repair, with `autoNumber.at` (`create`, `post`) as in `schemas/config.ts`.
3. **Import cycles: none.** The import graph of `packages/records/src` has no cycle on either side nor in the result. `system.ts`, `system.mts`, `index.ts`, `documents.ts`, `computed.ts`, `numbering.ts` and `actions.ts` each load alone.
4. **Importer scan (permissions.md 6.2): holds.** The scan cuts the ending off, so `system.mts` counts as the module. Its importers are `computed.ts` (listed) and `system.ts` (the module). An import planted in `get.ts` was caught.
5. **History rows of `history: false` types: none on any path of `documents.ts`.** Inserts and updates go through `afterSave`, deletes through `afterRemove`; both ask `writtenOnce`, and nothing in the file writes a history row itself.
   Shown by a throwaway test with `rt_invoice_tax` registered `history: false`: 0 rows in `record_versions` after `insertSystemRows`, `writeSystemColumns` and `replaceSystemRows` (one delete, one insert).
   No test in the tree covers `documents.ts` on such a type; T16CS01b's brief asks for the insert case.

## Open for T16CS01b (not repaired here)

- **The number fill no longer locks or updates such a row.** What T16CS01a's report left open (the job ends in 42501) is closed by the merge: T15DS09 put `notFixed` into the page and the count, and `lockDrafts` into `numberChange`,
  and T16CS01a made both leave out every row of such a type. Shown by the throwaway test: `{ handled: 0, more: false }`, the row stays at version 1.
- **What stays open is only silence.** A row of such a type without a number never gets one, and with a pattern that needs a company the fill answers `unnumbered: 0`, although the row has no number.
  `create` numbers a new row; `insertSystemRows` does not, by its own rule, so its caller must give the number. No test in the tree holds the fill on such a type; T16CS01b should add one.
- **Updates and locks of `documents.ts` on such a type are not refused by the code.** `writeSystemColumns`, `replaceSystemRows` and `readChildren` lock `for update`. On a table without the `UPDATE` grant the database would refuse them (read from the code, not run on such a table).
  Where the grant exists, `writeSystemColumns` raises the version and leaves no history row. `insertSystemRows` is the only one of the writes fit for such a type. No such table exists yet.
- The comments of `documents.ts` ("each row has its history row") do not name the exception.

## Frozen files

- `records.md`: against T16C only T15DS09's sentences of 3.1, 3.2 and 6.8 are added; every line of T16CS01a's clauses is there. `configuration.md`: T15D's text, one sentence in 2.3, unchanged on T16C's side.
- Record lines: the hashes on disk are those of the lines and of the manifest (`a01170ac...`, `5e0adcd4...`). The merge line names the hashes of both sides; the repair cut it to the four parts the check asks for.

## Planted faults (each taken out again; `git status` shows this report only)

| Fault | Seen |
| --- | --- |
| `afterSave` without `writtenOnce` | 3 cases of `no-history.test.ts` fail |
| `system.ts` without the export of `allowsInChange` | cases of `allows-in-change.test.ts` fail |
| `computed.ts` imports `../system.ts` (T16C's side of the conflict) | 6 cases of `numbers-entity.test.ts` fail |
| `store/get.ts` imports `../system.mts` | `system-importers.test.ts` fails |
| the fill without `notFixed` and `lockDrafts` | 3 cases of `posting-numbers.test.ts` fail |

## What I ran

- The running `pnpm verify` (not mine), log `.tmp/T16C-merge3-verify.log`: `exit 1`, see finding 1.
- `pnpm test packages/db/test/feed-roles.test.ts`: 10 passed.
- `ERP_CONTRACT=1 pnpm test packages/records/test/documents packages/records/test/numbering packages/permissions/test/contract packages/api-contract`: exit 0, 26 files, 1,232 tests passed.
- The throwaway test of finding 5 and of the fill: 2 passed (its first run failed on a wrong value in the test itself); removed.
- `tsx` on the seven modules of finding 3: all load. A script for cycles and one for the line count, both outside the tree.
- The five planted faults with the tests named in the table.
- `node tools/checks/frozen.mjs`: exit 0. `node tools/checks/frozen.mjs --reviewed`, with this report in place: exit 0.

## What I read

- `autobuild/reports/T16C-merge-3.md`; parts of `T16CS01a.md` and `T16CS01a.review.md`; parts of `autobuild/steps/T16CS01b.md`
- The merge (`git show --remerge-diff`), the repair commit, and the differences of the result to both sides in contracts, manifest and `packages/records/src/store`
- `packages/records/src`: `system.ts`, `system.mts`, `store/after-write.ts`; most of `store/documents.ts` and `store/document-locks.ts`; parts of `store/numbering.ts`, `store/actions.ts`, `model/typed-tables.ts`, `model/schema.ts`
- `packages/records/test/documents/no-history.test.ts`; parts of `support.ts`, `system-writes.test.ts`, `posting-numbers.test.ts`
- `packages/permissions/test/contract/system-importers.test.ts` and its list; `docs/contracts/permissions.md` 6.2; parts of `tools/checks/frozen.mjs`, `tools/verify.mjs`, `packages/db/test/feed-roles.test.ts`
