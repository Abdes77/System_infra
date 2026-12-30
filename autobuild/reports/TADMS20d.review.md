# TADMS20d · review

Reviewed in lane 7 (`/var/tmp/tadm-lanes/7`), uncommitted, by an agent that did not see the work. No fault was found in the rules, and no
line of code was changed. Twelve tests were added and three assertions made stricter, for planted faults that no test caught and for
the questions of the brief's section "Review". No frozen contract file changed. Nothing was copied from elsewhere (rule 7): no row for
`THIRD_PARTY.md`.

Changed after the full run: /var/tmp/tadm-lanes/7/packages/server/test/advertising/managed/deposit-settle.test.ts (no full run was made in the lane; the one full run of the join covers it)

## Problems found

1. **SHOULD, honest tests: six of 54 planted faults passed every test, and seven more would have** (tests added; no code changed).
   Shown by a run that passed with the fault in place:
   - less that arrived was written also when the entry took another amount than was asked for: `an entry that took another amount than
     was asked for proves nothing, however long it is listed`;
   - `listedFrom` of the long list judged by the rows as they were before that list, so the deposits this very list ties to a row did
     not count (46.00 for 48.00): `less that arrived is proven only once the deposits this very list ties to it are listed too`;
   - money in by hand lowered the figures of the month: one more line in `money back that is found: the figures of the month fall once`;
   - a reading of the instant of the one that stands was not stored: `a reading of the instant of the one that stands is stored, an
     older one is not`;
   - `ourCostMinor` without the losses that stand: `ourCostMinor` added to `also when only tax inside a deposit was proven`;
   - the older reading compared as a text and not as an instant (an older one in the form `…T10:00:00Z` took a loss back and was not
     stored): `an older reading whose instant is written without milliseconds corrects nothing`.

   Seen by reading, and their tests written before the fault was planted, so it was not shown that the builder's tests miss them:
   - `transfers_long_read_at` written with `now` and not with the instant the read began. The builder's helper gives `askedAt` and `now`
     the same value in every call, so no test of the builder could tell them apart: `a list counts from the instant its read began, not
     from the one it is written at`;
   - the month of money that moved taken in UTC (every test of the builder runs in UTC, so the new input `timeZone` of `settleDeposit`
     had no test at all): `money that moved counts in the month of the account's zone, by the list and by the word of staff`;
   - tax proven for a deposit that was silent lowered the month: `tax inside a deposit that was silent lowers no figure of the month`;
   - the month lowered when an entry is given to money back that was done: `a return that counted twice counts once when its entry is given`;
   - reversals not counted in what stands for the job: `a loss that was taken back no longer counts against what the job may bear`;
   - what the word of staff found not told to the limit of the losses: `an unclear entry that staff call a transfer: the loss stands only
     where the last balance had that money`;
   - an unclear entry found now taken off the last balance: one more entry in `stands while the last balance speaks for it, whatever is found`.
2. **Note, money, low; not in this step's files:** a fault in the instant from which TikTok's list is read after a long pause
   (`readListFrom`, TADMS20a, in `main`). `maySettle` and `planTransfers` rest on `transfers_long_read_at` and are right only when that
   read saw what it is taken to have seen. Area: reading the list (Q41.1242); severity: money, low, because what is seen at the next
   reading still counts in `putIn`; repaired by TADMS20c. The case is with the orchestrator, not in this file (contract section 4).
3. **Notes, no change** (lines for `autobuild/FINDINGS.md` below): the 5 minutes that tell an answer from an entry; a loss taken back
   too early after money back that the answer called done; `done` by staff on an entry of money back of which nothing came to us; how
   long money in can wait while twins go on.

## The deviations, the three named ones first

Asked of each: can it let more be sent than was paid in, or hold a customer's money for ever?

- **The 5 days that also run from each tied deposit ended by a late entry.** Accepted. More sent: no. `done` for money in never lowers
  what counts as put in (silent and done both count); the deviation only makes `done` later. It is needed for what `ended_at` means:
  with the letter of the brief a reading made while the other deposit's money is still on its way counts as proof of a gap. Held for
  ever: only in one case, and then by the same reasoning that makes the rule right. While deposits tied to the silent one keep being
  sent at most 5 days and 10 minutes apart **and** each of them is ended by an entry 5 minutes or more after it was sent, neither
  `done` nor `failed` is allowed, and the silent amount stays put in. It ends as soon as one of them is ended by the answer of its
  call, or 5 days pass without one. With answers that come at once (the usual case) it does not arise: `twins that go on for ever`
  shows the way out. Two limits of the rule, both on the side the builder's own finding names already: a row that the list ends within
  5 minutes of its claim counts as ended by the answer; and an answer `done` counts as arrived.
- **The new input `timeZone` of `settleDeposit`.** Accepted. It decides one thing: in which month money that moved is taken off the
  base, when staff settle an entry of an unclear type. Neither question applies. A wrong zone moves the base of one month by that
  amount at a month's turn; so TADMS27 passes the account's zone, the one `applyTransfers` gets, never the zone of the member of staff.
  It had no test; it has one now. Contract section 7 needs the member.
- **Money back whose amount with tax is 0 or above.** Accepted. More sent: no. It only ever makes less count as returned: the entry ends
  no deposit back and stands as a row that has not come back. Held for ever: no. Staff call the deposit back `failed` and the entry
  `failed`; then the gap of a dated reading shows the amount and it is written off as our loss, which is what contract section 6,
  point 30, wants of what TikTok keeps. Two things it does not mend: a deposit back that the **answer** called done still counts as
  returned in full, as before this step; and when staff call such an entry `done`, its amount counts as returned and no column holds
  it as our cost (the table cannot hold a 0). The wire gives both amounts the sign of `amount_type`, so "above 0" cannot come from
  TikTok; 0 can.
- An unclear entry of money in that staff call `failed` lowers the month; proven tax lowers it also for a deposit younger than the last
  reading; `writeOff` with nothing allowed answers `ok` with 0; `planTransfers` is exported: all on the strict side or without effect on
  money, accepted. The size (644 and now 1,697 lines): one rule serves the list, the word and the model; no clean cut.

## Run, and tried to break

- **A model of my own for the pure rules** (`.tmp/rv-probe.ts`, 230 lines, not in the repository): deposits in and back of 12.00 to
  22.00 that collide by their tax (none, inside, on top), answers done, none and refused, money that moves up to 5 days late or never,
  entries listed up to 5 days late and up to 10 minutes early, what TikTok keeps of money back, one open deposit at a time, the list
  read by `readListFrom`, and staff who say at random **every** word `maySettle` allows, `failed`, `done` and `done` with each entry.
  Count after every step: what counts as put in is not below what arrived or is on its way, less what came back to us.
  **Without transfers by hand: 0 of 88,000 histories wrong by a word of staff.** With transfers by hand 6 of 12,000, each the case the
  review of TADMS20e names (a transfer by hand that equals a deposit in doubt takes its place until that deposit's own entry is
  listed), not the word. Without any word 15 of 80,000, by 2 units each: money back that the answer called done and of which TikTok
  kept a part, until the other entry is listed (the open point of contract section 6, point 36).
- **`listedFrom`, a chain it does not see:** none found that tax can make. Each link was followed by hand: the entry of a tied deposit
  goes to a row that either shares one of the three amounts or holds an entry with `net_minor` null, and that row was sent at most 5
  days and 10 minutes after it; the tie is not symmetric, and that is right (the long list's own proof needs the other direction only
  through an entry, which it has). One exception that no platform makes: an entry whose amount without tax is above the one with tax.
- **One euro, late, taxed, twice and under another account's id:** on the tables, `1.00 that is listed late, taxed, twice and under
  the id of another account counts once` (one row, 1.00 put in, 0.19 our cost, nothing written by the list with the foreign entry).
- **Written off on every day of a month with figures a day late:** on the tables, 40 days over a month's turn, a reading, a list (long
  each seventh day), the job and staff every day, 3.00 of tax out of the balance each evening: never more is written off than TikTok
  had taken by the reading that proves it, no reading takes anything back, and in the end all 90.00 are off and `putIn` is what was
  spent and lies there.
- **Planted faults: 54 different ones in `deposit-settle.ts`**, one at a time, each with a run of the step's test file, by a script that
  restores the file and compares its sha256. Rules: `tiedTo` and `listedFrom` (6), `arrivedFrom` (3), the entry with 0 (1),
  `planTransfers` (5), `applyTransfers` (8), `lastBalance` (4), `applyReading` (5), `maySettle` and the entry that is given (9), the
  word on the tables (4), the write-off (8), `ourCostMinor` (1). 41 were caught by the builder's tests; 13 are problem 1 and are caught
  now. None is left: after the last run the file has the sha256 it had before the first (`47fd0351…`), and each of the 54 places
  stands once in its unplanted form.
- **Speed of the rule on a large account:** 1,000 deposits of one amount, all tied: `listedFrom` 87 ms, `maySettle` 88 ms; 2,000: 320 ms.

## Callers and readers

`deposit-settle.ts` is new: nothing outside its test and the model calls it (`grep` over `packages/*/src` and `apps/*/src`).
`accountOf` of the store is only exported, its text is unchanged, its one new caller is `settleDeposit`. `books.staff` lost an argument:
its three callers (`model.test.ts` twice, `random.ts`) were changed with it. The model's staff now ask `maySettle`; that is no weaker
than before, because the old ones answered by the truth. `failed_by_amount` stands in the set of rare faults, found by its named test.

## For the steps that follow

- **TADMS18e:** nothing of this step is read by it. `deposit-amount.ts` is byte for byte as TADMS18d left it; `needOf` and `costOf`
  take the guard's input and `bookedMinor`, never the rows.
- **TADMS25a:** `ourCostMinor` of `applyTransfers` is of one TikTok account: the tax that entries proved (the sizes of `moved_minor`
  less `net_minor` of done transfers, rows by hand too) and the losses that stand. It is not the `ourCostMinor` of `judgeInvoice` and
  is never added to it or compared with it. This step changes nothing in `tasks.ts` and puts no task: `deposit_outside`,
  `deposit_unclear` and `deposit_loss` are put by the callers, after the transaction.
- **TADMS20c:** the note of problem 2. `long: true` only for a read from 35 days back. `askedAt` is the instant before the first request
  of the read. Read the balance in the same run when a list found money back, before `deposit_outside` is judged.
- **TADMS21:** read the balance in the run in which money back was done by the answer, too: until then every later list or word that
  writes a row judges the losses by a balance that still holds that money, and takes back a loss by its amount (strict; the job writes
  it off again a week later, or staff must). The long read before the job's write-off, as the review of TADMS20e says.
- **TADMS27:** pass the account's zone to `settleDeposit`; a note of at most 500 characters; show `twin_open` with `from`, which moves
  while twins go on; an entry of an unclear type whose row says less than nothing came to us should not be called `done`.

Lines for docs/DECISIONS.md:
- TADMS20d (review): the builder's deviations are accepted: `done` for money in also waits 5 days from each tied deposit that an entry ended 5 minutes or more after it was sent (never lets more be sent; holds a silent amount only while such twins go on at most 5 days and 10 minutes apart); `settleDeposit` takes `timeZone`, the account's zone, for the month of money that moved; an entry of money back whose amount with tax is 0 or above ends no deposit back and stands as one of an unclear type.
- TADMS20d (review): no code changed; twelve tests added and three made stricter in `deposit-settle.test.ts`, for 13 of 54 planted faults.

Lines for autobuild/FINDINGS.md:
- TADMS20d review (open, money, low; for TADMS20c, in `readListFrom` of TADMS20a): the instant from which TikTok's list is read after a long pause; `maySettle` and `planTransfers` of TADMS20d rest on `transfers_long_read_at`. The case is with the orchestrator.
- TADMS20d review (open, low; for TADMS21 and TADMS20c): after money back that the answer called done, or that an earlier list found, every later list or word of staff that writes a row judges the losses by the last balance, which still holds that money, and takes back a standing loss by its amount; it is written off again a week later. Read the balance in the same run.
- TADMS20d review (open, low; for TADMS27 and the chain session): money in that is silent can be called neither `done` nor `failed` while deposits tied to it are sent at most 5 days and 10 minutes apart and each is ended by an entry 5 minutes or more after it was sent. Decide whether a longest wait is wanted.
- TADMS20d review (note, low): a deposit that the list ends within 5 minutes of its claim counts as ended by the answer of its call in `arrivedFrom`; the row does not say how it ended.
- TADMS20d review (note, low; for TADMS27): staff who call an entry of money back of which nothing came to us `done` make its amount count as returned, and no column holds it as our cost; the table cannot hold a 0.
- TADMS20d review (note): in the reviewer's model a transfer by hand that equals a deposit in doubt hides that deposit until its own entry is listed (6 of 12,000 histories), and money back done by the answer of which TikTok kept a part counts whole until the other entry is listed (15 of 80,000, by 2 units): both known since the review of TADMS20e, neither made by a word of staff.

Ran:
- `lane.sh run 7 node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/deposit-settle.test.ts packages/server/test/advertising/managed/deposit-store.test.ts packages/server/test/advertising/managed/model`: with my first three tests exit 0, 198 tests; on the final files exit 0, 3 files, 207 tests
- `MANAGED_MODEL_RUNS=5000 lane.sh run 7 node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/model/model.test.ts` on the final files: exit 0, 652 tests, `5000 histories: over 0, out 0, starved 0, loss_stands 0, unseen 0, over_month 0, left 0`
- on the final files: `tadm-checks.mjs needs tadh` ok, `apart` ok (61 files), `contract` ok (5 copies), `scope TADMS20d` ok, `tests packages/server/test/advertising/managed` exit 0 (28 files, 1,354 tests)
- `flock /var/tmp/tadm-lanes/lock/phases lane.sh run 7 autobuild/steps/phases.sh` on the final files: typecheck exit 0, lint exit 0, check exit 0
- `lane.sh run 7 pnpm exec vitest run packages/server/test/advertising/managed/deposit-settle.test.ts`: 81 and then 82 tests, exit 0; `pnpm exec biome check --write` on that file
- the planted faults: 44, then 15 (5 of the first again and 10 new), then 1 again, by `.tmp/rv-faults.py`; `sha256sum -c` of the source and model files afterwards
- my own model: 28,000 histories in seven settings (one with a pause in reading), then 80,000 without transfers by hand, and single histories replayed step by step; a timing probe with 100 to 2,000 rows
- stopped and not counted: one run of the test file that waited for a full run of another step until its time limit; it was run again
- by mistake one log of the model run was written to `.tmp/` of the main checkout; it was moved into the lane, nothing else there was touched
- not run, as told: `save`, the full `pnpm verify`

Read:
- autobuild/steps/TADMS20d.md; the contract sections 1 to 5, 6 (points 10, 14, 17, 29, 31, 36), 7 (deposit-amount to deposit-settle) and 8 from the file itself; Q41.1242 and Q41.1243 in autobuild/specs/TADM/SPEC.md; autobuild/steps/TADMS18e.md and TADMS25a.md; the plan's entry of this step; autobuild/steps/lane.sh, phases.sh, and `scope`, `contract` and `verified` in tadm-checks.mjs
- autobuild/reports/TADMS20d.md, TADMS18d.review.md and TADMS20e.review.md, whole
- packages/server/src/advertising/managed/deposit-settle.ts, deposit-store.ts, deposit-match.ts, deposit-loss.ts, deposit-gap.ts, deposit-amount.ts, look-times.ts, whole; `git diff HEAD` of the store and of the four model files; `list` and `staff` of model/books.ts
- packages/server/test/advertising/managed/deposit-settle.test.ts, whole; support.ts (`inTx`, `later`)
- packages/db/migrations/tenant/4120_ads_managed.sql (the checks and indexes of `ads_deposits`); packages/ads-wire-tiktok/src/transactions.ts (`signed`, `entryOf`) and answer.ts (`idAt`)
