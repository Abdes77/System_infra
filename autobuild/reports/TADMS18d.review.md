# TADMS18d · review

Reviewed in lane 1 (`/var/tmp/tadm-lanes/1`), uncommitted, by an agent that did not see the work. One fault about money found and mended, eight tests
added for faults that no test caught. No frozen contract file changed. Nothing copied from elsewhere (rule 7): no row for `THIRD_PARTY.md`.

Changed after the full run: /var/tmp/tadm-lanes/1/packages/server/src/advertising/managed/deposit-store.ts, /var/tmp/tadm-lanes/1/packages/server/test/advertising/managed/deposit-store.test.ts (no full run was made in the lane; the one full run of the join covers both)

## Problems found

1. **MUST, money: what TikTok keeps of money back counted as returned** (`entryColumns`; mended).
   50.00 asked back, the entry says 50.00 left the account and 45.00 came to our Business Center. On the real table the row became
   `moved_minor` -50.00, `net_minor` -50.00, so `sizeOf` counted 50.00 as returned: `putIn` 50.00 where `expected/money.json`,
   `moved-more-in-less-back`, says 55.00. The 5.00 were free and could be sent once more (more out than was paid in), and no column held
   them as our cost. Seen in a run before the mend (`matchTransfers` gives `netMinor` -50.00, the stored row `-5000/done/-5000/-5000`,
   `putIn` 5000 of 10000 in). Cause: the brief's rule puts the amount farther from 0 into `moved_minor` (the table's check
   `ads_deposits_net_range` wants that) and `netMinor` into `net_minor`; for money back `netMinor` is the entry's amount without tax, so the
   nearer amount was written nowhere. `giveEntry` lost it the same way when an `outside` row of such an entry was given to a deposit of ours.
   An `outside` row itself counted right (its `delta_minor` is the nearer amount).
   **Change:** for money back, where the two amounts of an entry differ, `net_minor` is the one nearer to 0, whatever `netMinor` says. So
   `sizeOf` (the smallest of the three) counts what came back, `gapMinor` (the highest of `delta`, `moved`) still takes off what left, and the
   row holds both amounts again for `amountsAstray` and `giveEntry`. Money in is unchanged. This departs from the letter of the brief
   ("`net_minor`: `netMinor` when it is not 0, has the sign and is not farther from 0 than `moved_minor`, else null"): line for
   `docs/DECISIONS.md` below. Tests: `money back of which TikTok keeps a part counts with what came back, also when it is given` (by the
   list through `matchTransfers`, and by `giveEntry`; `putIn` is the one of `money.json`), the table of money back (`-600 and -500`: net
   -500), one more line of the table of rows (`600, 600, 500` and its mirror, the case itself).

2. **SHOULD, honest tests: eleven of 55 planted faults passed every test** (tests added; no code changed). One is an equal mutant
   (`isTransfer` on a row of ours: such a row has `is_transfer` true by the table's check). For the others:
   - no lock on the balance row: the two races of the file were held apart by the locks on the deposits, or by the insert of the balance
     row. An account with a balance row and no deposit was not raced. Added to `two connections at once leave the numbers of one of the two
     orders, 20 rounds` (the builder's report says "no lock" was caught; that fault took out more than this one lock);
   - `readAccount(…, 'for update')` did not have to lock: `readAccount for update makes the balance row and holds the account until the
     transaction ends`;
   - `giveEntry` did not have to move `seen_minor`: `what is seen follows a deposit that is given its entry`;
   - money back in doubt could be taken off `seen_minor` before it is done: the line `in doubt` of `money back, %s: counts as not returned`;
   - a claim and an end in the very instant of a reading, a second reading of the same instant (it stands, and is no dated one after a claim
     of money back): `in the very instant of a reading: …`;
   - `balanceWithRows` could add money back: `only money in that was done since the balance was asked for is added to it`;
   - an entry with another end than `done` (the old assertion was refused by `mayEnd` before the entry was looked at): two lines in `writes
     ended_at with every end …`;
   - an `outside` row could follow `seen_minor` at a reading: a second reading in `an outside row and a loss never change what is seen`.

3. **Note, no change: an entry of money back whose amount with tax is 0** (the brief's line "5.00 and 0 … the same for money back") counts
   as 5.00 returned though it says that nothing came to us; the table cannot hold a 0. Only a platform that says so; line for
   `autobuild/FINDINGS.md` below, and a word for TADMS20d.

## The deviations, the two departures first

Question for both: can it let more be sent than was paid in, or hold a customer's money for ever?

- **Money back claimed while a balance was on its way (not the same numbers in either order).** Accepted. More sent: no. Against the
  letter, `seen_minor` is only ever higher (money in claimed since counts by its `sent_at`, also when the reading is written after it; money
  back is taken off only where the balance certainly had it), `out_minor` only lower, and the reading is no dated one, so nothing is written
  off by it. The same numbers in both orders could only be had by never taking money back off before the next reading, which holds more,
  or by taking it off always, which takes it off twice when the balance lacked it already and hides money put in by hand. Held for ever:
  no. It ends with the next reading asked for after the claim (probe: 100.00 then 50.00 at the reading 8 minutes later). Without any
  reading: a suspended account loses `seenMinor` at once in `moneyOf`, a closed one after 7 days. Left: an open account that never answers
  again keeps it until staff close it (FINDINGS line).
- **Money back claimed before a balance was asked for and done after it does not lower `seen_minor` (letter of Q41.1240).** Accepted, same
  reasoning: only higher. It is the ordinary course of money back that takes time: the reading made during the doubt still shows the money.
  Probe: `putIn` 100.00 instead of 50.00 and `unexplained` 50.00 until the next reading. So the step that finds money back reads the
  balance again in the same run (the model's `list()` does: `if (backFound) this.read()`); see "For TADMS20d".
- A deposit back in `sending` that goes back to `ready` leaves `out_minor` lower until the next reading: strict, accepted.
- `balanceWithRows` for the losses: right, and needed (test `money in that was done after … never hides a loss`). It also adds an `outside`
  deposit in whose entry is later than the balance: the strict side.
- `noteReading` throws for a day or month that is not the instant's; a balance asked for before the suspension leaves the mark; two
  readings of one millisecond: the last stands (now tested); `given:<entry id>`; `insertRow` of `outside` by `entryColumns`; `endRow` and
  `giveEntry` throw for a step the spec does not know; `readAccount … 'for update'` makes the balance row (now tested): all accepted.
- Size (about 2,100 lines with the review's tests): one lock and one rule of time serve every function; no clean cut. Accepted.

## Run by hand: a reading, a claim and an end, on the real tables

100.00 in before, a reading of 95.00 half an hour before; then 50.00 in, or back, `done`. A = asked, C = claimed, E = ended; written in the
order of the third column. All columns of the balance and the deposit were printed and compared; `base_minor` null throughout.

| Money | Happened | Written | balance | `seen` | `out` | dated | `putIn` | after the next reading |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| in | A, C, E | R C E; C R E; C E R | 90.00 | 150.00 | 10.00 | yes | 150.00 | 150.00 |
| in | C, A, E, balance has it | C R E; C E R | 140.00 | 150.00 | 10.00 | yes | 150.00 | 150.00 |
| in | C, A, E, balance lacks it | C R E; C E R | 90.00 | 100.00 | 10.00 | yes | 150.00 | 150.00 |
| in | C, E, A | C E R | 140.00 | 150.00 | 10.00 | yes | 150.00 | 150.00 |
| back | A, C, E | R C E | 90.00 | 50.00 | 10.00 | yes | 50.00 | 50.00 |
| back | A, C, E | C R E; C E R | 90.00 | 100.00 | 10.00 | **no** | 100.00 | 50.00 |
| back | C, A, E, balance lacks it | C R E; C E R | 40.00 | 50.00 | 10.00 | yes | 50.00 | 50.00 |
| back | C, A, E, balance has it | C R E; C E R | 90.00 | 100.00 | 10.00 | yes | 100.00 | 50.00 |
| back | C, E, A | C E R | 40.00 | 50.00 | 10.00 | yes | 50.00 | 50.00 |

Within one line every order of writing leaves the same row. The only line where the order shows is the sixth against the fifth, the
builder's first deviation. Never is `putIn` below what lies there or was spent.

**A number read outside the transaction that writes it:** none found. Every write goes through `lock` (balance row, then the deposits by
id, then one fresh read in the same transaction under read committed); `seen_minor`, `out_minor`, `base_minor` and `balance_since_minor`
are computed from that read. `accountOf` reads `account_id` before the lock; it never changes. What comes in from outside by design:
`balanceMinor` of a claim ("read before") and `spentMinor` of a reading; the caller has to read the spending in the same transaction.

## Planted faults

61 different faults, each with one run of the step's test file, each taken out again (`cmp` with the copy made before, and the same
sha256 before and after every batch).
- First batch, 55 on the store with the mend: 44 caught, 11 not (problem 2). After the added tests: the 10 real ones again, all caught;
  6 more (no lock at all; money back taken off before it is done; `out` by the rows as they are now; no look at the losses; an overlapping
  reading dated; the nearer amount only without `netMinor`): 5 caught, 1 not (money back in doubt), caught after its test.
- On the final text of the mended rule, 4: the builder's code again (red: `a new row for -600 and -500`), the nearer amount also for money
  in, only without `netMinor`, the farther amount as net: all caught.
- Areas: the older reading, 21 days, one reading a day, the day and month, the suspension mark (first stays, ends, earlier one arriving
  later, no balance written), `unreadable_since` (first stays, cleared, older than the reading), `balance_since_minor` (highest, lowest,
  before the claim, ended since), `lowerBase` (month of the base, the instant of the reading, the sign), the claim (currency,
  `paused_seconds`, the index), `entryColumns` (delta, moved, net, both directions), `endRow` (`sent_at`, a certain refusal, a settled
  `outside` row, back to `ready`, the note, an entry with another end, a second entry), `giveEntry` (direction, unclear type, `ended_at`,
  `seen`), `insertRow` (`sent_at`, `ended_at`), `blindSince` and `moneyOf` (open account, earliest, read after staff's word, 7 days,
  suspended), `balanceWithRows`, `endedSince`, `overlapsBack`, `sinceReading`, the base never copied, a rounded bigint, the locks.
None is left: `sha256sum -c` of the three files after the last check says OK.

## Callers and readers

The store is new: nothing outside its test calls it yet (`grep` over `packages/*/src` and `apps/*/src`). `sizeOf` of `deposit-amount.ts`
is only exported, its text is unchanged; its callers are `ourRows` there and the store. Readers of `moved_minor` and `net_minor`: `sizeOf`,
`gapMinor` (deposit-gap.ts lines 92 to 99), `amountsAstray` and `provenNet` (deposit-match.ts); all three agree with the mended columns
(`provenNet` looks at money in only). The whole folder `packages/server/test/advertising/managed` passes (27 files, 1,270 tests).

## For TADMS20d

1. **`net_minor` of money back is the nearer amount of the entry, not `netMinor` of the pair.** Whether a pair "has brought it already"
   is not `row.netMinor === netMinor`: compare the row with `entryColumns(entry, netMinor, row.deltaMinor)`, or leave every pair alone whose
   row has the id and a `net_minor`. Else each read writes, and audits, the same row again. `model/books.ts` (yours) stores
   `movedMinor = entry.outOfCenterMinor`: the same count by `sizeOf`, other columns than the real table.
2. **`endRow` `done` to `done` with an entry writes `moved_minor` and `net_minor` anew:** with `netMinor` null it takes a proven
   `net_minor` of money in away (the deposit counts whole again, the base was lowered before). Call it only as the brief says: the row has
   the id, `net_minor` is null and `netMinor` is not.
3. **`noteReading` throws** while `lossToReverse({ rows, spentMinor, seenMinor: null }, balanceWithRows(rows, { askedAt, balanceMinor }),
   blindSince(balance, timeZone)?.at) > 0`, also for a balance asked for before a suspension that goes on. `applyReading` uses exactly
   these three, read under the same lock (`readAccount(tx, id, 'for update')`), after it knows that the reading is not older than
   `balance.balanceReadAt` and not `suspended`.
4. **`insertRow` of a loss does not call `lowerBase`:** both in your transaction, a reversal with the amount below 0. `insertRow` of an
   entry whose id a row has already fails at the index as an error of the database: look at the rows under the lock first.
5. **`lowerBase` for money back that is found** (by reading the code, not run): it lowers `out_minor` whenever `moved.at` is not after
   `balance_read_at`. A row that was `sending` or `unknown`, or that ended after that balance was asked for, counted as returned in
   `out_minor` already; `lowerBase` for it lowers twice (strict: the month's room is smaller by that amount until the base is copied
   anew). Call it for a row that was `failed` before `balance_read_at`, and for a new `outside` transfer back.
6. **`unexplained` can be above 0 for a while without money by hand:** after money back that a reading overlapped, or that was read
   during its doubt, by its amount until the next reading. Read the balance when money back is found, before `deposit_outside` is judged.
7. **`endRow` and `giveEntry` throw** for a step the spec does not know (a row `failed` by `answer` that is found, an `outside` row that
   is `failed`, a row with another id, an entry with another end than `done`). `applyTransfers` must not reach them for such a pair, or
   the whole list fails at every read. `giveEntry` compares neither amounts nor times: `maySettle` has to.
8. **An entry of money back with `outOfCenterMinor` 0** and another amount without tax would end its row as `done` and count as returned
   in full. Do not let such a pair end a deposit back, or leave it to staff.
9. `readAccount(…, 'for update')` makes a balance row for any id: check first that the id is this tenant's account.
10. Our cost of a row on the real table is the size of `moved_minor` less the size of `net_minor`, in both directions (for money back
    `moved_minor` is the farther amount).
11. Nothing writes yet: `reads`, `last_complete_at`, `looked_at`, `paused_seconds` after a claim, `small_since`, `back_since`,
    `back_asked_*`, `closed_at`, `closed_by_hand_at`, `next_at` but through `endRow`. Each step adds its function in the store.

Lines for docs/DECISIONS.md:
- TADMS18d (review): `entryColumns` departs from the letter of the brief for money back: where the two amounts of an entry differ, `net_minor` is the one nearer to 0, whatever `netMinor` says. Reason: `moved_minor` holds the farther one (check `ads_deposits_net_range`), `sizeOf` counts money back with the smallest of the three, and with `netMinor` the amount that came back to us was written nowhere: 50.00 asked back, 45.00 came, 50.00 counted as returned (`expected/money.json`, `moved-more-in-less-back`: `putIn` 50.00 instead of 55.00, and 5.00 sent once more). Contract section 7 (`entryColumns`) and point 36 (our cost: the sizes of `moved_minor` less `net_minor`) need the half-sentence.
- TADMS18d (review): the two departures of the builder (money back that overlaps a reading takes the strict side and is no dated reading; money back claimed before a reading and done after it does not lower `seen_minor`) are accepted: `seen_minor` is never below the letter of Q41.1240, `out_minor` never above, and both end with the next reading.

Lines for autobuild/FINDINGS.md:
- TADMS18d (review, open, for TADMS20d): an entry of money back whose amount with tax is 0 while its amount without tax is not (the brief's line "5.00 and 0") ends its deposit as `done` with `moved_minor` and `net_minor` of the amount without tax, so it counts as returned in full though it says that nothing came to us; the table cannot hold a 0. Only a platform that says so. Mend: such a pair ends no deposit back.
- TADMS18d (review, open, for TADMS20d and TADMS19b): `seen_minor` stays higher by the amount of money back that a reading overlapped, or that was read during its doubt, until the next reading; `unexplained` names it meanwhile. An open account that never answers again keeps it until staff close the account (then `moneyOf` leaves `seenMinor` out after 7 days). Read the balance when money back is found.
- TADMS18d (review, note): the builder's fault "no lock" was caught only because the locks on the deposits and the insert of the balance row held the raced writers apart; the lock on the balance row alone was not proven until an account with a balance and no deposit was raced.

Ran:
- `lane.sh run 1 node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/deposit-store.test.ts`: before any change exit 0, 71 tests; on the final files exit 0, 79 tests
- `lane.sh run 1 pnpm exec vitest run packages/server/test/advertising/managed/deposit-store.test.ts`: after each change (74, 78, 79 tests, exit 0; once a parse error of my own test, mended)
- a probe test of my own on the real tables (the nine lines above, each with the next reading; money back of which a part is kept, by the list and as `outside`), removed again
- the planted faults: 55, then 17, 1 and 4, by a script that plants one, runs the test file with `--bail=1` and restores the file; `cmp` and sha256 after each batch
- `flock /var/tmp/tadm-lanes/lock/phases lane.sh run 1 autobuild/steps/phases.sh` on the final files: typecheck exit 0, lint exit 0, check exit 0
- `lane.sh run 1 pnpm exec biome check` and `biome format --write` on the two changed files (two lines were too long)
- on the final files, in one call: `tadm-checks.mjs needs tadh` exit 0, `apart` exit 0, `contract` exit 0, `scope TADMS18d` exit 0, `tests packages/server/test/advertising/managed` exit 0 (27 files, 1,270 tests)
- not run, as told: `save`, the full `pnpm verify`

Read:
- autobuild/steps/TADMS18d.md, autobuild/steps/TADMS20d.md, the contract parts 1 2 3 4 6.10 6.14 6.17 6.29 6.31 6.36 7.deposit-amount 7.deposit-match 7.deposit-loss 7.deposit-gap 7.deposit-store 8, Q41.1240 and Q41.1201 by `tadm-checks.mjs req`
- autobuild/reports/TADMS18d.md; autobuild/reports/TADMS20e.review.md (d), (e), (f); autobuild/FINDINGS.md TADM-F20 to F29; autobuild/steps/lane.sh, autobuild/steps/phases.sh
- packages/server/src/advertising/managed/deposit-store.ts (whole), deposit-amount.ts (whole, and its diff), deposit-loss.ts (whole), deposit-match.ts (lines 1 to 200), deposit-gap.ts (the lines that read `movedMinor` and `netMinor`), look-times.ts (lines 1 to 52), request.ts (how it locks)
- packages/db/migrations/tenant/4120_ads_managed.sql (`ads_balances`, `ads_deposits`, their checks and indexes)
- packages/server/test/advertising/managed/deposit-store.test.ts (whole), support.ts, model/platform.ts (`moved`, `list`), model/books.ts (`read`, `list`), expected/money.json (`moved-more-in-less-back`), expected/read.ts (the readers), attacks/*.json (no case names this step)
- packages/ads-wire-tiktok/src/transactions.ts (`signed`, `entryOf`: how the two amounts of an entry get their sign)
