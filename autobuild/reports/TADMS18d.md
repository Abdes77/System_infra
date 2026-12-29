STATUS: DONE

Built by two builders in lane 1, one after the other: the first wrote the store and most of the tests (parked on 25 December 2026), the second added
`noteTransfersRead` with its tests, repeated every check on the final files and proved the one planted fault that was open. Uncommitted. No `save` and no
full `pnpm verify`, as the lane's rule says: they are the orchestrator's.

## What is built

- `packages/server/src/advertising/managed/deposit-store.ts` (new, 834 lines), the one reader and writer of `tenant.ads_deposits` and
  `tenant.ads_balances`, with every function of contract section 7. Every write goes through the inner `lock`: the balance row first (made when there is
  none, so that the first two writers meet too), then the deposits by id, then one fresh read. `seen_minor` and `out_minor` follow from the last reading
  and the times of the rows (`sinceReading`, `rowsAt`), not from who wrote first.
- `noteTransfersRead` (new since the parking): each of its two instants only moves forward, on its own. A long read older than the last short one but newer
  than the last long one moves `transfers_long_read_at` alone.
- `packages/server/test/advertising/managed/deposit-store.test.ts` (new, 1,113 lines, 71 tests).
- `packages/server/src/advertising/managed/deposit-amount.ts`: the word `export` before `sizeOf`.

## The orders of a reading, a claim and an end

Example: 100.00 in before, the reading says 90.00 there and 10.00 spent, then 50.00 more in, or 50.00 back. The deposit ends as `done`.
"asked" is when the balance was asked for, "stored" when `noteReading` ran.

| Direction | Happened | Stored in the order | `seen` | `out` | dated |
| --- | --- | --- | --- | --- | --- |
| in | asked, claimed, ended | any of the three | 150.00 | 10.00 | yes |
| in | claimed, asked, ended | reading before or after the end | 100.00 | 10.00 | yes |
| in | claimed, ended, asked (140.00 there) | one | 150.00 | 10.00 | yes |
| back | asked, claimed, ended | reading before the claim | 50.00 | 10.00 | yes |
| back | asked, claimed, ended | reading after the claim, before or after the end | 100.00 | 10.00 | **no** |
| back | claimed, asked, ended (40.00 there) | reading before or after the end | 50.00 | 10.00 | yes |

The fifth line is the only one in which the order of claim and reading shows, see the first point under "Deviations:".

## Done when

All commands ran through `lane.sh run 1` on 29 December 2026 on the final files (sha256 `4a465a52...` store, `bd6d1bb6...` test, `c0b5f6bd...`
`deposit-amount.ts`; the same before and after the planted faults).

| Command | Result |
| --- | --- |
| `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/deposit-store.test.ts` | exit 0, `Tests 71 passed (71)` |
| `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed` (whole folder, not asked for) | exit 0, 27 files, `Tests 1262 passed (1262)` |
| `node tools/verify.mjs --only typecheck` | exit 0, `pnpm typecheck ok in 86.1 s` |
| `node tools/verify.mjs --only lint` | exit 0, `pnpm lint ok in 39.5 s` |
| `node tools/verify.mjs --only check` | exit 0, `pnpm check ok in 118.5 s` |
| `node autobuild/steps/tadm-checks.mjs needs tadh` | exit 0, `tadm-checks needs: ok` |
| `node autobuild/steps/tadm-checks.mjs apart` | exit 0, `apart: 59 files read`, ok |
| `node autobuild/steps/tadm-checks.mjs contract` | exit 0, `contract: 5 copies`, ok |
| `node autobuild/steps/tadm-checks.mjs scope TADMS18d` | exit 0, `tadm-checks scope: ok` (run before this text was written; the same three code files) |

Where each item is tested, all in `deposit-store.test.ts`:
- First reading of a month, overlaps, `balance_since_minor`, `ended_at`: `the first reading of a month copies ...`; the block `a reading, a claim and an
  end in every order`; `keeps the highest balance for money in, the lowest for money back`; `a reading while the row is ready leaves it null`; `writes
  ended_at with every end, and done to done leaves it`.
- `entryColumns` (each line and its mirror on the real table) and `giveEntry`: the block `what an entry writes`.
- Older, suspended, overlapping, claimed again: `an older reading that arrives later changes nothing`; `suspended on the last day of a month and read
  three times ...`; `money back: gone when ...`; `takes the row that is ready and begins its doubt anew`.
- `tax that lowers the balance frees nothing`; `money-4 by moneyOf ...`; `old-gap-of-tax: ...`; `money back that is found later lowers ...`.
- `noteTransfersRead`: the block `a list of transfers that was read to its end` (short, long, nothing else written; an older read that arrives later; an
  account without a balance row).
- Attack cases: the block of that name, now with `noteTransfersRead` by tenant B; `two connections at once: one open deposit, 50 rounds`; `a second open
  deposit that no lock saw ...`. No case of `attacks/*.json` names this step. One writer only: `no other file writes the two tables`.

## Planted faults, and that none is left

27 different faults were planted, each with one run of the step's test file; every one is caught.
- 22 by the first builder, on the store without `noteTransfersRead` and before the last tests were added; not repeated: an older reading is stored; claims
  since the reading are forgotten; a claim adds nothing to `seen`; money back taken off although the balance may lack it; money back taken off by its end;
  an overlapping reading is dated; `out` counts what ended since; money back of an overlap counts as there in `out`; no look at the losses; the losses
  without `blindSince`; the losses with the bare balance; the last suspension stays; an earlier balance ends the suspension; the base follows the new
  number; `balance_since_minor` of a ready row; the claim keeps the doubt; `done` to `done` moves `ended_at`; no lock; an entry of another sign is
  believed; an unclear entry becomes a transfer; the `outside` row keeps its entry; `lowerBase` takes the base of later money.
- 5 now, on the final files: `seen_minor` counts while the account is suspended (it had survived the first time; now caught by `money-4 by moneyOf`); a
  short read moves the long instant; a long read leaves the short one; an older read moves the instant back; both instants follow the short one.

None is left: `cmp` of the store with the copy made right before the planting is equal, and `sha256sum -c` of all three files says `OK`.

## Known doubts, for the reviewer first

- The first deviation below: is the strict side right for money back that overlaps a reading, though the brief asks for the same numbers in either order?
- The second one departs from the letter of Q41.1240.
- Money in that was claimed before a balance was asked for and is still in doubt is not added to `seen_minor` (the letter of Q41.1240). While it is
  in doubt, money put in by hand can hide behind it in `putIn`, up to its amount.
- An `outside` deposit in that is found after a reading leaves `out_minor` too low until the next one (the strict side).
- `giveEntry` does not compare the amounts of the two rows; `maySettle` of TADMS20d has to.

Rule 14: nothing generic was built, so nothing was searched for; used are `localDay` of `@erp/money` (day of a zone) and the rules of `deposit-amount.ts`, `deposit-loss.ts` and `look-times.ts`.

Provides: `packages/server/src/advertising/managed/deposit-store.ts`: `BalanceRow`, `StoredAccount`, `readAccount`, `blindSince`, `moneyOf`, `balanceWithRows`, `noteTransfersRead`, `noteReading`, `noteUnreadable`, `claimRow`, `entryColumns`, `endRow`, `giveEntry`, `insertRow`, `lowerBase`, all with the signatures of contract section 7; the input types `ReadingInput`, `ClaimInput`, `EndInput`, `InsertInput`

Deviations:
- **Money back claimed while a balance was on its way.** The brief wants the same numbers in either order. For money in that holds. For money
  back it cannot hold together with "never more out than paid in": when the reading is stored after the claim, nobody knows whether its balance
  has the money. I took the strict side: `seen_minor` stays higher by that amount and `out_minor` is lower by it until the next reading, and
  the reading is not dated (that part is the brief's). When it is stored before the claim, the balance certainly had the money and both are
  exact. Whether the end comes before or after the reading changes nothing. Cost: a customer's money is held until the next reading of that
  account, and `unexplained` can name it until then.
- **Money back claimed before a balance was asked for, and ended after it**, does not lower `seen_minor`, though Q41.1240 says "less those back that
  became `done` since". The usual case is a transfer without an answer that the list finds later: the balance lacked the money already, it
  would be taken off twice, and that would hide money put in by hand (test `money nobody explains is not hidden …`).
- A deposit back in `sending` at a reading, which then goes back to `ready`, leaves `out_minor` lower by its amount until the next reading; when it
  went back first, not. Lower is the strict side.
- `noteReading` judges the losses with the balance *with every deposit of the rows in it* (`balanceWithRows`): money in that was done after the balance was
  asked for is added. With the bare balance that money hid a loss that has to be reversed.
- `noteReading` throws when `day` or `month` is not the one of `askedAt` in `timeZone`: a wrong day would lead to a wrong write-off.
- A balance asked for before the suspension but arriving after it is stored, and the mark stays; likewise `unreadable_since`, when the failed
  look came later than the balance was asked for. The first suspended reading is the first by the time it was asked for.
- Two readings asked for in the same millisecond: the one stored last stands, because neither is older.
- `giveEntry`: `<id>` in `given:<id>` is the entry's id; the row's own id when the entry's would be too long for the column.
- `insertRow` of `outside` takes the amount from `entryColumns` and not from `deltaMinor`, and throws for an entry that moved nothing.
- `endRow` and `giveEntry` throw for a step the spec does not know (a doubt back to `ready`, a certain refusal that is found, a second entry for a row).
- `readAccount(…, 'for update')` makes an empty balance row for an account that has none. That the id is the tenant's account is the caller's to check.
- Size: about 1,950 lines instead of 770, more than half of it tests; there is no clean cut, because one lock and one rule of time serve all.

For the next steps:
- **Columns that nothing writes yet**: `reads`, `last_complete_at`, `looked_at`, `paused_seconds` after a claim (TADMS19b, 20c), `small_since`, `back_since`, `back_asked_*` (TADMS21,
  27), `closed_at` and `closed_by_hand_at` (TADMS23b). Contract section 7 now says that each step adds its function in this file.
- **Whoever closes an account**: `blindSince` counts staff's word (`closed_by_hand_at`) only with `closed_at` set, as the contract says "for a closed account".

Also changed: packages/server/src/advertising/managed/deposit-amount.ts (`sizeOf` is exported now, one word: `seen_minor` counts a deposit with the same amount as `putIn`, so the rule stands once)

Skipped: none

Lines for docs/DECISIONS.md:
- TADMS18d: a reading of the balance that was asked for before money back was claimed and stored after it takes the strict side until the next reading: `seen_minor` keeps the amount, `out_minor` counts it as gone, and it is no dated reading. Reason: nobody knows whether that balance has the money. Stored before the claim, the numbers are exact; so for money back, and only for it, the order of claim and reading shows.
- TADMS18d: `seen_minor` deviates from the letter of Q41.1240 ("less those back that became `done` since"): money back is taken off only when it was claimed after the last reading. Claimed before it and found later, the balance lacked it already; taken off twice it would hide money put in by hand.
- TADMS18d: `out_minor` counts the rows as they were when the balance was asked for: what ended since then was in doubt.
- TADMS18d: `noteReading` judges the losses with the balance plus the deposits in that were done since it was asked for (`balanceWithRows`), and refuses a day or month that is not the one of the instant.
- TADMS18d: the id of an `outside` row whose entry was given away is `given:` and the entry's id.

Lines for autobuild/FINDINGS.md: none. The two of the parked report are settled by the plan's change: contract section 7 names `noteTransfersRead`, built here, and the brief of TADMS20d passes the balance of `balanceWithRows` to `correctLosses`.

Verify: exit 0 in 2958 s (2561 test files, 112938 tests)
