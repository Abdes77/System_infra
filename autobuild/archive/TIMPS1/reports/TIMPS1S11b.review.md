# Review of TIMPS1S11b: what a restore does to the versions an import remembers

One real fault found and repaired, two gaps in the tests closed. The rename, the hook and the settling do what the brief asks. No frozen contract file changed.

## Found and changed

1. **Medium: a restore between the reading of the history and the commit of `settleRun` (`packages/server/src/intake/settle.ts`).** `settleBatch` asked the history which rows were written, and only then opened its commit. A restore that committed in between took a write back, but the row still became `written`.
   The reading is older than this step (S09b), but this step made it harmful: `untouchedSince` then set the link to the restored record's version, so a version a person wrote last passed for the import's, and the next import would overwrite it. It needs a restore within milliseconds of a settling.
   Repair: the history is asked inside the commit, which holds the tenant's records lock shared while the swap takes it exclusively. `writtenBy` (`packages/records/src/store/written.ts`) takes `Pick<TenantDb, 'read'>`, so it can be asked in a running transaction; nothing else in it changed.
   New test in `settle.test.ts`, "a restore between the reading of the rows and their commit: a write it took back is none". Red before: `written: 2, refused: 0` instead of 1 and 1.
2. **An existing test had to be adapted for it:** "a row handed over again between the reading and the commit is not touched". It put its change into the second `db.read` and expected two reads; there is one now. The change now comes in through a pre-commit check, at the same moment (page read, commit not begun). The assertions on the answer and the ledger are unchanged; the count of reads is replaced by "the change ran exactly once".
3. **Low, tests: no test held the type in the two history conditions** (the hook's and that of `untouchedSince`). With it taken out, both suites stayed green. `intake.test.ts` now changes the record of another type that has the same id, and `written.test.ts` has a case for it. Both are red without the condition.
4. **Low, tests: no test held the tenant in the hook.** New test: the hook is told tenant A inside a transaction that sees B, and must leave B's links alone; told B, it moves them (rolled back).
5. `docs/DECISIONS.md`: one line on point 1.

## Faults planted, one at a time, each put back

| Taken out or changed | Seen |
| --- | --- |
| Hook: the history; its record id; its `>` made `>=`; the record's type; the record's id | tests fail |
| Hook: the type in the history | green before, fails now |
| Hook: both tenant conditions of the update and the join | only the new test fails |
| `recordTables`: the layout; the typed tables | tests fail |
| `untouchedSince`: the history; its record id; the record's type | tests fail |
| `untouchedSince`: the type in the history | green before, fails now |
| `setLinks`: without `untouchedSince`; moving the link without `next` | tests fail |

Not held by a test: one tenant condition of the hook alone, and those in `untouchedSince`. Row security and the other condition give the same answer, so no result can show it. A record that is gone has no condition of its own (the join finds none); the test's `gone` link covers it.

## Looked for: a person's change no longer seen after a restore

- The rule rests on "every write that raises a record's version leaves a history row". I read every place in `packages/records/src/store` that raises it (create, update, remove, owner, numbering, links): each hands a history row to the step after its write. Computed fields are written without a new version, as before; that is no person's change. No code in the product deletes history rows.
- Read: a number is never used twice, as a restore goes above all the tenant ever had. So `next` (the link's number plus one) cannot meet a person's write by chance.
- Read: `linkOf` takes the link with the greatest number. The link of the last write is the one that is raised, so the order stays.
- Read: the callers. `settleRun` is called by the sweep only, `afterWritten` by `settleRun` only, `ledgerOf` by tests only.
- No place in code, tests or tools still names the old column; only `docs/design/part-40-core.md` does (CORRECTIONS 12).
- For TIMPS2, agreed with the builder's report: when a newer run is settled before an older one, an untouched record stays "changed here". That is the safe mistake. I read this and did not test it.

## The two files outside "Owns"

Both are right. `packages/server/src/intake/mark.ts` names the column in SQL and would fail without the change. `packages/records/src/store/written.ts` holds the question about record data where the brief's rule 14 wants it, and server and restore share its list of record tables.

## Run on the final tree

- `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each.
- `pnpm test packages/server-admin/test/restore packages/records/test/written.test.ts`: exit 0, 20 files, 217 tests.
- `pnpm test packages/server/test/intake packages/db/test packages/server/test/isolation/intake.test.ts`: exit 0, 234 files, 6,764 tests. `isolation/fence.test.ts` does not exist.
- `timps1-gate.mjs cases 1 3 8 9 10 11 15 16` and `fences`: exit 0, ok.
- Not run, as the brief says: the whole `pnpm verify`. Not measured again: the cost with 20,000 links.

`versions.ts`, `swap.ts`, `replay.ts`, `swap-support.ts`, `swap.test.ts` and `other-tenants.test.ts` are unchanged. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
