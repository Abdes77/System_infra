# Review of TS9CS02

No serious problem. Four small corrections were made in the copies, and the report was brought in line with them. No product code, no file in `autobuild/steps`, no `autobuild/plan.json` and no frozen contract file was changed.

## Problems found and corrected

1. **Medium: a contract sentence that TS9CS05b would make untrue was missed.** docs/contracts/records.md §6.7 says that a stored answer given with `fresh: true` "holds every change committed before the call". Once TS9CS05b lifts the guard for reporting handles, a copy that is behind cannot promise that. The report said that no other clause contradicts the new sentences. `TS9CS02-briefs/TS9CS05b.md` now extends the sentence for records.md with `fresh`, and names the comment of `fresh` in packages/records/src/contract.ts under Owns. A search of `packages/server/src/print`, `packages/server/src/reports` and `procedures/csv.ts` finds no caller that asks with `fresh`.
2. **Low: the gate did not look for `reporting-handle-live:`.** TS9CS05b may rewrite this TS9B test as an exception but must keep its tag. The check of store-answer.test.ts in `TS9CS02-briefs/plan.json` now looks for that tag beside `computed-at-copy:`.
3. **Low: wrong reason in TS9CS07.** With the measure hidden, `report.table` asks the store for its own visible count; only the pivot and the chart use `keysOnly`. The numbers stay 33 + 9 = 42 of 80. Corrected in `TS9CS02-briefs/TS9CS07.md` and in `Open:` 2 of the report.
4. **Low: the list of replaced sentences in TS9CS12 was incomplete.** The TS9B section of docs/ARCHITECTURE.md also says that printed files count live and that `totals.plan` reads the `figure` and `chart` blocks. Both are added.

`TS9CS02.md` was edited in three places to match items 1 to 3 (the line of TS9CS05b, `Compared:` 4, `Open:` 2).

## Checked in the code

- **Copies against originals:** every copy was compared with `diff`. No "Done when" item, test tag, model or review is gone. The one softened "Do not change" line is the exception for `reporting-handle-live:` (`Open:` 1). I agree with it: the old expectation and Q32.56 exclude each other.
- **Item 2:** `storeDeps.policy` and `MemberAccess.policy` are one object, the effective policy. `rollups` and `explainTotals` are set only for a request. Both stores of `exportReport` come from `exportAccess`, whose policy joins `read` and `export`.
- **Item 3:** both keys already reach `matchRollup` and `answerFromRollup`; only `unknownMembers: q.thenBy !== undefined` keeps `thenBy` live. The two tests named in TS9CS04 are the only ones in store-answer.test.ts that expect advice `group` for `thenBy`.
- **Item 4:** the three quoted contract sentences are there word for word.
- **Item 9:** the guard is there as described. A handle with the option counts as a reporting handle also when no copy is configured, so `stored-no-copy:` needs the guard lifted too. After that, `computedAt` limited by `tx.asOf`, the one-hour and 120-second rules, `accessIn` and the memory rule cover what the guard protected, by reading.
- **The counts of TS9CS07** (45 answers, 33 and 9 spreadsheets) were derived again by hand from part-10b-oracle.ts, load.ts and the four report blocks; the result is the same.
- **Names and paths:** every full file path named in the copies exists, or is a file a later step creates. Suite limits, `platformDatabaseIds`, `READ_ONLY_PROCEDURES`, `questions(state)[1]`, `TEST_FILES` and the "not measured" rule of the KPI tool were checked.

## Commands

- The validation command of the brief, with the corrected copies: `"result": "valid"`, 13 steps, no errors, exit 0. Both archive folders are there. The longest brief has 94 lines.
- `node tools/verify.mjs --only lint` and `--only check`: exit 0.

## Not run

- The full `pnpm verify`, the typecheck and the tests: only Markdown and JSON under `autobuild/reports` changed.
- Whether TS9B's statements run on a real standby is not known from reading. `replica-two-keys:` of TS9CS05b has to prove it.
