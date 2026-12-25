May merge: the merge of main 70fff32fe into track TS9B (506d3d813) loses no line of main, and its four repairs (reporting copy, standby, staff log, audit cut) hold and are pinned by tests that fail without them. No MUST was found. Three SHOULDs were repaired with a test each, one is left open in `autobuild/FINDINGS.md`.

# TS9Bmergemain: independent review of the merge of main into track TS9B

The reviewer did not see the work. The code was judged first; the merge report was opened after the view below was formed, and agrees with it. Nothing is committed or pushed.

## Findings

| # | Grade | Where | What | Outcome |
| --- | --- | --- | --- | --- |
| 1 | SHOULD (main's own fault, not the merge's) | `packages/records/src/store/totals.ts:259` (`totalsKey`) | The key of the totals memory held the first group key and the columns, not the second key. Two totals that differ only in the period of `thenBy` on one `date` field read the same column (the period is in `Key.outer`), so they shared an entry: the second caller got the first one's groups for up to 60 s. Wrong numbers, no access crossed (same rule, same hidden fields). The merge report names it (2g) and left it. | Repaired: `key2` is part of the key. |
| 2 | SHOULD (trap between the two sides) | `packages/records/src/store/actions.ts:90`, `get.ts:244`, `rollup/store-totals.ts:71` | The track's `ReadAccess.read` is "the rule `conditions` was compiled from", which stored totals reduce. Main's `actionAccess` narrows an access by a named action's condition and kept `read`, so on such an access the member was false. Nothing asks totals with an action today (`list` alone), so no answer was wrong; a later `totals` with an action would have been answered for the read rule alone. | Repaired: a narrowed access has no `read`; an access without it is never reduced. |
| 3 | SHOULD (missing test) | `packages/runtime/src/data/RuntimeDataProvider.tsx:622` | The conflict was resolved rightly (`computedAt` and `advice` come from the data that may be shown), but no test failed when they were read from the withheld data again. | Test added. |
| 4 | SHOULD, left open | `packages/records/src/store/rollup/maintain.ts` (`tableOf(type)`), `rollup/match.ts` (`defHash`) | When main's part 33 starts to copy a type's records to its own table, the move must show in the type's `storage` and `table`, or call `rebuildRollups`. Until now this stood only in the merge report, which is archived. | `autobuild/FINDINGS.md`, `TS9Bmergemain-2`. |

Seen and not changed:

- `isLastWord` (`packages/server-admin/src/procedures/totals-rollups.ts:262`) compares by the stored hash of the old row. After the type's hash changed (another storage, table or field type) staff's "off" no longer holds the definition under its new hash. That is so for every "off" of staff, also the first one, and follows from the track's rule that a new hash is a new definition. Not from the repair.
- After a standby switch the definitions made by staff and staff's "off" are gone. Decided and written down by the merge (`docs/DECISIONS.md`, `docs/RUNBOOK.md`); copying definitions alone would be worse (a `live` definition without rows answers zero).
- `signin:routes`, `signin:existing-sessions` and `signin:library-facts` at 30 s stand exactly at 1.5 times the longest time on record (20 s, T05S15); measured here 7.9 to 8.0 s.

## What was repaired, and the test that failed before

| Repair | Test | Before the repair |
| --- | --- | --- |
| 1: `key2` in `totalsKey` | `packages/records/test/totals-memory.test.ts`, "does not share two queries that differ in the second grouping alone" | failed: the query by year was not computed (0 computations, expected 1) |
| 2: no `read` on a narrowed access | `packages/records/test/rollup/store-answer.test.ts`, `action-narrowed:` (both storages) | failed: `narrowed.read` was the read rule |
| 3: test only | `packages/runtime/test/data/offline-reads.test.tsx`, "a total the server refuses on a re-read shows nothing of the answer before, its computedAt / advice included" | passes on the merge; fails (2 cases) when the hook reads `q.data` |

Two decision lines were added at the end of `docs/DECISIONS.md` (repairs 1 and 2). Repairs 1 and 2 change code of the record store that carries the read rule; nobody else has read them.

## The seven points

1. **What the merge changed beyond an automatic one.** Read: `git show --remerge-diff 506d3d813` for product code and tests, and `git diff 70fff32fe...HEAD --stat -- packages tools`. Every conflict is a union of both sides. Beyond resolving: the refusal on a reporting handle (`store/index.ts:57`), the three tables in `STANDBY_SKIP` and `STANDBY_EMPTIED`, `staffTenantDb` in the four staff procedures, the cut of kind `totals` in `audit.ts:79`, the limits, and three tests that met new behaviour of main. All are right.
2. **A stored total that shows too much or differs from the live answer.** None found.
   - Every `createRecordStore` in `packages/server/src` and `packages/server-admin/src` was followed. `rollups` and `explainTotals` are set in one place, `accessFor` (`context.ts:290`), only with `fromRequest`, which only `withAccess` sets (`middleware/rpc.ts:305`). API keys (`role-access.ts`), workflows, webhooks, inbox, booking, print, `access-explain.ts`, `usage-sweep.ts` and the staff `tenant-config.ts` build their stores without them: always live. A job that reads as a member is live (test `jobs-live:`).
   - `storeDeps` holds `rollups` and has one reader, the CSV export on the reporting copy. The store refuses stored totals on a reporting handle itself (`readsCopy`); `trackingAsOf` keeps the marker (`...db`). No other caller makes a reporting handle. No other handle or replica of main reads tenant rows for a request.
   - What is reduced is `ReadAccess.read` of the same `readAccess` call the live statement is compiled from; `compileRule` reads `when` and `via` only, and main did not change it. Tags become hidden fields before the store; named actions do not reach `totals` (and see finding 2); `legalEntity` is an id like `orgUnit` in `FIELD_TYPES`, lower-cased on save like it; the year 0000 is refused by the same `checkExpr`.
   - The assistant uses the request's store. `groundedTotals` asks with `fresh: true`: a stored answer only when no change of the type is waiting. The other tool call may be up to 120 s old, as the design allows a request.
   - New writers of records on main: the number fill writes a new version and `record.updated`; kept files are attached by the ordinary save; packs write records only through returned events; part 33 copies nothing yet (finding 4). Main's `TotalsQuery` gained no member.
3. **Main's rules on the track's code.**
   - Staff: all four `totalsRollups.*` call `staffTenantDb` before anything of the tenant is read, the published configuration included; before it only the platform's runtime row and the shape of the ids are looked at. A refused call (no such type, no such rollup) leaves its row; `logged.test.ts` and `part-32.test.ts` (`staff-ids:`) prove it.
   - Audit log: rows of kind `totals` hold counts only. `applied`, `built` and `deleted` count records of types the row does not name and reach only a reader of all records of every type; the others count rollups. The staff rows hold ids; the one that names a type (`totalsRollups.create`) is `{}` for a reader who may not read it (`auditDetailsFor`). The export answers through the same `auditItems`. No webhook event is defined for a `totals.*` topic and no procedure of the workspace reads the outbox. The swap's `totals: { marked }` is cut by main's own entry.
   - Standby: `tools/standby/tables.mjs` is the only list; the three tables are skipped and emptied. Restore: `totals_rollups` keep, rows and members transient, and the swap's `records.totals.rebuild` runs after main's `lockBeforeSwap` without holding anything a writer of holds waits for. Export and deletion: tests pass.
4. **Lines of main lost.** None. For the 59 files both sides changed, `git diff 70fff32fe 506d3d813` was read for every removed line: the statement moved to `totals-sql.ts` (main's three edits in `totals.ts` are there), `sharedTotals` renamed `fromRequest` (no caller of the old name left), `TO_SET_ASIDE` (same text), `EPOCH` and `HORIZON` built from the exported expressions, and extended counts, comments and titles. `docs/contracts/tenancy.md` keeps main's §1.4 and §1.7 with the track's sentences.
5. **The two repairs of commit c646c0fe1.** Both right. `inChanges`: after `TotalsMismatch` the rollup is read again under the lock and replaced only while active; `TotalsBusy` ends the run as "work left"; a switch-off without the lock between the two reads can only be `config`, which the plan may make again anyway. `isLastWord`: the newest row of the hash decides, as `planRollups` reads it (`order by id`, the order of making). Each has a test that fails without it (breaks 5 and 6).
6. **The acceptance limits.** No cap raised, no `minPassed` changed, no suite dropped: main and the merge both sum to core 12,600 s and extras 3,520 s; `test:rollups` (+175) is paid by the four `signin:*` limits (-40, -45, -45, -45). Measured here, each alone: `signin:takeover` 16.3 s (limit 35), `signin:routes` 8.0 s (30), `signin:existing-sessions` 7.9 s (30), `signin:library-facts` 7.9 s (30), `test:rollups` 89.7 s and, with the new test, 102 s (limit 175; 1.5 times 102 is 153).
7. **Honest tests.** Eight breaks, each undone; `git status` shows only the files of this review.

## The breaks

| # | Break | Test that failed |
| --- | --- | --- |
| 1 | `store/index.ts`: `&& !readsCopy(ctx)` removed | `store-answer.test.ts`, `reporting-handle-live:` (both storages) |
| 2 | `totalsRollups.rebuild` opens the tenant with `getTenantDb` | `logged.test.ts`: "totalsRollups.rebuild", "finds no opener ...", "read the configuration after the log row", "the six moved files ..."; `part-32.test.ts`, `staff-ids:` |
| 3 | `audit.ts`: the entry `totals` of `COUNTS_OF_ALL` removed | `audit.test.ts`, "the upkeep of stored totals: its counts of records ..." |
| 4 | `tables.mjs`: one table out of `STANDBY_EMPTIED` (and, in a second run, one out of `STANDBY_SKIP`) | `tools/standby/test/tables.test.ts`, "names design 2.2, the change feed of part 6 and the stored totals of part 32 exactly ..." |
| 5 | `totals-sync.ts`: the check for an active rollup before the replacement removed | `totals-sync.test.ts`, "a rollup with damaged rows that staff switch off just before it is replaced stays off ..." |
| 6 | `totals-rollups.ts`: `isLastWord` not asked | `totals.test.ts`, "staff-switch: off is the last word also when it is asked of the older row ..." |
| 7 | `context.ts`: stored totals without `fromRequest` | `request.test.ts`, `jobs-live:` and `convert-passes:` |
| 8 | `RuntimeDataProvider.tsx`: `computedAt` and `advice` from the withheld data | none before this review (finding 3); now `offline-reads.test.tsx` |

## Commands and results

| Command | Result |
| --- | --- |
| `pnpm db:setup`, `pnpm db:migrate` | ok, nothing to apply |
| `pnpm test` on `store-answer`, `logged`, `audit`, `part-32`, `tools/standby/test/tables` | 124 passed |
| `pnpm test` on `packages/records/test/rollup`, the three `totals-*` background tests, `packages/server/test/totals`, staff totals and lifecycle, export-delete, restore swap, db totals and tenant tables, runtime stored totals, jobs run, permissions part 32, staff isolation, coverage, gate, both API contracts | 2,163 passed |
| `pnpm test` on csv, `packages/server/test/ai`, context | 479 passed |
| `pnpm test tools/standby` (under break 4) | 299 passed, the one named test failed |
| `ERP_SLOW_TESTS=1 pnpm test tools/standby/test/setup.slow.test.ts tools/standby/test/sync.slow.test.ts` | 19 passed |
| After the repairs: `pnpm test packages/records packages/runtime/test/data` with the server tests of totals, feed, csv, part 32, audit, records, staff log, staff totals, totals sync | 5,108 passed, 4 skipped |
| After the repairs: `pnpm test packages/permissions` with csv and part 32 | 15,115 passed |
| `pnpm test:rollups` after the repairs | exit 0 in 102 s |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each (lint failed once on the order of an import this review added; corrected) |
| `node tools/checks/frozen.mjs --reviewed` | frozen ok: 53 files |

No frozen contract file was changed by this review. No file was copied from elsewhere. No server is left running.

## Not checked

- The full `pnpm verify`, the browser and accessibility suites, the KPIs, `test:split`, `test:legacy` as a whole (only the rollup folder ran in the legacy layout) and K1 with its coverage count: they follow.
- The slow standby switch tests and `rehearse:standby`.
- The merged shared documents line by line; of them only the three contract files, the runbook paragraph on a switch and the decision lines of the merge were read.
- The migration order from an empty database, and the screens of `apps/admin`.
- The track's own code beyond the places main touches: the matcher, the upkeep and the plan were read to follow the callers, not reviewed again.

## Added at closing (by the track session, not by the reviewer)

The repair of `totalsKey` (finding 1) is not in the tree in the form described above: main's own repair of the same fault (pull request 186) was
merged instead, with main's tests.
