# Review of T18L merge 4 (`main` at 37dc321c4c into the track)

Verdict: the merge is good after one repair. Nothing of either side was lost or weakened. One item outside this branch must be settled before the second of T18L and T16C lands (open 1).

## Found and repaired

1. **Medium. A deletion that main's release closed at the line and that died right after lost its mark.** Main's standing has no hash and no chart, so this release always finds other rows there and writes the tables again. It took `removalStartedAt` back, although the closing was committed long before and stays. Until the next line `removalBegun` answered false: staff could reopen a tenant whose database takes no write any more. The pass also counted as a try, so after three it ended `failed` `kept_rows_changed` in that state. Both were shown with a failing test first.
   - `lifecycle/delete.ts`: the mark stays when this deletion had come to its line before and the closing already stood; a pass of an earlier release does not count among `KEPT_ROWS_PASSES`.
   - `kept-kinds.test.ts`: two new cases (after 1 and after 3 passes), and one for a tenant with rows of one kind only (no file, row or certificate entry for the other three).
   - One sentence in `docs/ARCHITECTURE.md`, one line in `docs/DECISIONS.md`.

No frozen contract file was changed.

## Open

1. **High, for the coordinator: T16C (`claude/final-build-t16c`, not merged) has `platform/4179_retained_stock_ledger.sql`.** Its full list lacks `ledgeraccounts`, and ours lacks `stockledger`. The number 4174 itself is free on every branch of origin.
   - T18L lands first: T16C adds `ledgeraccounts` to 4179, and turns `books: true` of its entry into `yearsFrom: 'books'`.
   - T16C lands first: 4174 has to become a number above 4179 with `stockledger` in its list (also in `plan.json`, the briefs and `t18l-checks.mjs`).
   - `retained-kinds.test.ts` compares the newest list with the kinds of all such files, so it goes red in either order until this is done.
2. **Low. Test databases with registered files of kind `ledgeraccounts` refuse 4172**, as the builder says; confirmed. The shared test database may need `delete from platform.retained_archives where kind = 'ledgeraccounts'` first. No hosted database is concerned.
3. **Low, not repairable here. A process of main's release that takes over a deletion of this release** knows neither the chart nor journal entries. With rows in an advertising table its look at the line differs and everything is written again; with none it can pass the line without a whole chart. It needs posted entries while old staff processes still run, so the ledger's key is to stay off until the release is out everywhere.
4. **Note.** The finished brief `T18LS08c.md` and `NEEDS.md` still say 1806; `docs/DECISIONS.md` explains it.

## Checked by reading

- Accounts: the closed column list is the track's, unchanged; years from the deletion. Advertising: `yearsFrom: 'books'` reaches `countedFrom` of the first row, as `books: true` did, in the only place main read it. Registry, `correctExpiry`, `lifecycle.setRetention` and the clean-up go by `counted_from`, so both follow.
- Any other `yearsFrom` is a TypeError; one setting leaves no meaningless pair. An empty table has no file and a standing of `0:0`.
- Standing: a hash of what is kept, on top of main's id and time; stronger for both. `began` is fixed per pass, so a resumed pass keeps its years.
- A line-by-line comparison of base, both sides and result for the 20 files both changed: only the lines about this merge differ. Every file of one side alone is identical, except those the report names.
- Existing tests: `advertising.test.ts` has one more entry, right. `delete-all.slow.test.ts` settles the planted charge before it counts, because settling writes an audit row; it now also checks the kept rows by id. Not bent: the settling by the runner stays proven in `advertising.test.ts`.
- 4174 is `not valid`, then `validate`, as 4172; it only widens, so the old release goes on. It is outside the block of part 18, against rule 1 of `CHAIN.md`; the reason is right and recorded.
- No SQL function, trigger or other constraint is replaced by both sides. The ledger and the advertising code share no table; neither needs to know the other.
- `plan.json`, `SPEC.md`, the briefs and `MIGRATIONS`: only the name and number of the migration differ.

## Ran (separate PostgreSQL)

- `kept-kinds` and `line` 135; `ledger-accounts` and `advertising` 23; `delete-all.slow` and `delete` 19; `refunds` and isolation `client-role` 20; `tenant-tables` 9; `retained-kinds` 3: all passed.
- Track first, simulated in a scratch database (1806 recorded, its file gone, 4172 and 4174 not applied), by a test removed again: 4172 refuses while a `ledgeraccounts` row stands; without it 4172 and 4174 apply, a second run applies nothing. The fresh and main-first orders are in `retained-kinds.test.ts`. `db:migrate` has no check mode.
- `heldMigrations()` of K4 names 4174 and tenant 1800 to 1805. The migrations check passes on 297 files, `frozen.mjs` on 54. Typecheck of `server-admin` and biome on the lifecycle files: clean.

Not run: `pnpm verify`, K1, K4 itself, the browser suites.
