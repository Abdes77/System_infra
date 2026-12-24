# T18L: review of the merge of T15D at T15DS09 (0afb05c6b)

Parents: 1a125bbbf (T18L), 20fa276b6 (T15D); merge base 78e8cd6c9.
Verdict: the merged product code is right and loses nothing of either side. I changed no product code. The merge left 17 tests of one file out of date (finding 1); two things had no proof (2 and 3). All three are repaired, in tests only.

## Findings by weight

1. **Medium, repaired: 17 attack cases of `packages/db/test/ledger/guards.test.ts` failed on the merged tree.** They are the 17 failures of the wide run. Each one moves a row to another tenant.
   - Every one is still refused, for the right reason. The guards of 1515 now refuse any change of `tenant_id` before they read a setting, with SQLSTATE 42501 and `a row of <table> stays with its tenant`. Before, a later check refused the same attack with DOCUMENT_POSTED, DOCUMENT_PARENT, DOCUMENT_TRANSITION, LEDGER_TENANT or row security.
   - Of the 17, 16 are cases (8 for each of the two app roles) and one is the closing KL2 case that judges the others.
   - No row changes: every case compares all ledger rows before and after, and that comparison passes.
   - The expected answer is now the exact code and message for the exact table. KL2 counts them all: 1,159 of 1,159 refused.
2. **Medium, repaired: after 1515 no test proved the trigger of 1804 on `rt_ledger_line` any more.** This is not a gap in the database. The guard of 1515 runs first, so no app role reaches `rt_ledger_line_tenant`, and the trigger could have been dropped unseen. The owner of the tables passes 1515, so a new case runs the attack as the owner and expects LEDGER_TENANT. With the trigger dropped, that case and KL2 fail and nothing else does. The other two parts of 1804 (the account trigger, the refused posting without balances) are still proved for both app roles.
3. **Low, repaired: `formulasOf` with `computedPatch` had no test, and today no real table can reach the difference.** On the document and line tables every column that takes no null and has a default is a system column, and no formula may stand on one. `rt_ledger_account` has such open columns, but the system writes refuse that table. The change is right and guards later columns. The new test declares `kind` of `rt_ledger_entry` (`not null default 'manual'` in the database) as a person's column, in the registry of that test file only. It covers an insert, an update that empties the result, one that leaves it empty, and the history.
4. **Low, repaired: nothing stopped a file from importing the system's writes straight from `store/documents.ts`.** The scan of permissions.md 6.2 sees `system.ts` and `system.mts`, not that file. A test of T18LS04b held only `store/system-read.ts`. It now holds `store/documents.ts` and `system.mts` too, and checks that the package root exports no name of the module. No such import exists today.

## What was compared

- **Files both sides changed.** I read the difference between git's own merge and the result. It holds only resolved conflicts, the `export` of `changedComputed` (T15D needs it) and the `formulasOf` change. Files changed by one side only equal that side, except `documents.ts` (that change) and `packages/records/test/documents/system-read.test.ts` (the longer list of exports).
- **`docs/DECISIONS.md`.** No line of either parent is lost. The two new lines are the merge line and the T18L line.
- **Computed values.** Every write of them uses the default for an empty result: `update` in `write.ts`, `clearChange` in `links.ts`, `numberChange` in `numbering.ts`, `writeComputed`, and `formulasOf`. `create` leaves an empty result out, so the table fills it. `writeComputed` keeps T15D's `lockDrafts` together with our defaults. The two remaining uses of `changedComputed` in `documents.ts` compare values the caller gave, which is right.
- **1510, 1515, 1802, 1804.** 1515 replaces the three functions of 1510, and 1804 one of 1802. They share no function, so their order does not matter. The entry's guard still runs first.
- **`@erp/records/system`.** The importers are those of the nine entries. `system.mts` is imported by `store/computed.ts` (listed) and by `system.ts`.

## Frozen contract files, reviewed as merged

- `docs/contracts/records.md`: right. All seven changes of T18L (3.2, 3.5, 6.8, 6.9) and all four of T15D (3.1, 3.2, 6.8, 6.15) are in it word for word. The sha256 05dd36fd... equals the file, `tools/contract-frozen.json` and the CONTRACT merge line. The line names the right two parents, 3cf42471... and 8adb3389....
- `docs/contracts/configuration.md`: right; it is T15D's file.
- I changed no frozen file.

## What I ran

`H=autobuild/steps/t18l-checks.mjs`; nothing was started while the wide run held the lock.

- `node $H alone pnpm exec vitest run` on `packages/db/test/{ledger,documents}`, `packages/records/test/{ledger,documents}` and `packages/permissions/test/contract`, before any change: 17 failed, 1,564 passed.
- The same on `packages/db/test/ledger` and `packages/db/test/documents` after the repair: 499 passed, KL2 1,159 of 1,159.
- `node $H beside` on the five folders at the end: exit 0, 24 files, 1,586 tests, with typecheck, lint and check.
- The new test also posts a ledger entry through T15D's system writes, with a number taken at posting: posted, balances equal to the lines.
- No full `pnpm verify`.

My own attacks (a throwaway file, removed). Both app roles, `erp.document_write` on and off; the rows of both tenants were the same afterwards:

| Attack | Refused with the setting on | Off |
| --- | --- | --- |
| post two entries, the second row leaves the tenant | LEDGER_UNBALANCED | DOCUMENT_SYSTEM_COLUMN |
| post an empty entry whose twin in B has balanced lines | LEDGER_UNBALANCED | the same |
| a draft moved to B and posted there by an upsert | 42501, stays with its tenant | the same |
| a line moved under the twin in B by a merge | 42501, stays with its tenant | the same |
| one statement that posts an entry and moves its lines to B | 42501, stays with its tenant | DOCUMENT_SYSTEM_COLUMN |
| a new line of A while the statement leaves | row security | the same |

A statement that leaves the tenant and comes back before its end posts, with right balances; so does the normal posting after it.

Planted faults, each taken out again:

| Fault | Caught by |
| --- | --- |
| `formulasOf` with `changedComputed` | the new `ledger/system-writes.test.ts`, both cases |
| `clearChange` in `links.ts` keeps the null | `ledger/refusals.test.ts` |
| `writeComputed` keeps the null | `ledger/refusals.test.ts` |
| `writeComputed` without `lockDrafts` | `documents/background-writes.test.ts`, 4 cases |
| the package root exports `insertSystemRows` | `system-read.test.ts`, 2 cases |
| a server file imports `system.mts` | the frozen scan and `system-read.test.ts` |
| a server file imports `store/documents.ts` | `system-read.test.ts` only (the new lines) |
| database: the guards of 1510 instead of 1515 | `guards.test.ts`, 19 failures; every attack is still refused, by the older checks or by 1804 |
| database: the balances function of 1802 instead of 1804 | `guards.test.ts`, 7 failures; the posting without balances passed |
| database: the trigger `rt_ledger_line_tenant` dropped | `guards.test.ts`, the new owner case and KL2 |

The three database faults were put into the local test database and restored; a hash over the functions of `tenant_fn` and all triggers was the same after each.

Not run as a fault: `numberChange` in `numbering.ts` (read only; `refusals.test.ts` has a case for it).

## What I read

- The merge against both parents and git's own merge; the store files named in the brief, `document-locks.ts`, `system-read.ts`, `system.ts`, `system.mts`, the typed-table registry.
- The migrations 1510 (its head), 1515, 1802 and 1804, and `tenant_fn.protect`.
- The attack tests of both tracks, the tests and helpers of the system writes, and the importer scan.
- permissions.md 6.1 and 6.2, the changed clauses of records.md and configuration.md, and the end of `docs/DECISIONS.md`.

## Files changed

- `packages/db/test/ledger/guards.test.ts`: exact answers of 1515, the owner case for 1804, one more attack (a draft's line moved to a twin draft).
- `packages/records/test/ledger/system-writes.test.ts`: new.
- `packages/records/test/documents/system-read.test.ts`: the import rules of finding 4.
