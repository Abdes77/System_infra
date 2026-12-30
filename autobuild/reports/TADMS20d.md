STATUS: DONE

Built in lane 7 on the reviewed TADMS18d, uncommitted. No `save` and no full `pnpm verify`, as the lane's rule says: they are the orchestrator's.

## What is built

- `packages/server/src/advertising/managed/deposit-settle.ts` (new, 644 lines): the functions of contract section 7. They write through
  `deposit-store.ts` only, under its lock.
- `packages/server/test/advertising/managed/deposit-settle.test.ts` (new, 1,440 lines, 70 tests). The size is above the 770 lines the contract aims at:
  one rule of settling serves the list, the word of staff and the model, and there is no clean cut.
- The model: staff go by the row's own entry on TikTok's page and ask `maySettle`; a long list writes less arrived (`proveLess`); an `outside`
  entry is given; the fault `failed_by_amount`; the history `entryOfAnotherAmount`.

## Done when

All commands ran as `lane.sh run 7 <command>` on 30 December 2026 on the final files (`sha256sum -c` of all seven after the last run: OK).

| Command | Result |
| --- | --- |
| `node autobuild/steps/tadm-checks.mjs needs tadh` | exit 0, `tadm-checks needs: ok` |
| `node autobuild/steps/tadm-checks.mjs apart` | exit 0, `apart: 61 files read`, ok |
| `node autobuild/steps/tadm-checks.mjs contract` | exit 0, `contract: 5 copies`, ok |
| `node autobuild/steps/tadm-checks.mjs tests` with `deposit-settle.test.ts`, `deposit-store.test.ts` and `model` | exit 0, 3 files, `Tests 195 passed (195)` |
| `MANAGED_MODEL_RUNS=5000 node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/model/model.test.ts` | exit 0, `Tests 652 passed (652)`, `5000 histories: over 0, out 0, starved 0, loss_stands 0, unseen 0, over_month 0, left 0` |
| `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed` (whole folder, not asked for) | exit 0, 28 files, `Tests 1342 passed (1342)` |
| `autobuild/steps/phases.sh` (typecheck, lint, check) | typecheck exit 0, lint exit 0, check exit 0 |
| `node autobuild/steps/tadm-checks.mjs scope TADMS20d` | exit 0, `tadm-checks scope: ok` (run on a draft of this report with the same code files; the text was finished after it) |

Where each item is tested (names in `deposit-settle.test.ts` unless another file is named):

- **`a silent deposit is not settled as failed while its entry stands in another row`**: the block of that name, cases (1), its end by the entry of day
  6, and (2). Red with the old rule planted (5 days, and no other deposit of the same amount without an id): (1), (2), `twins end`, `three for two`, the
  table and the property fail. The code was written first and the old rule planted afterwards, so "red first" was shown that way round.
- **The table, one second before and after**: the block `the table of settleDeposit`, pure; what each word writes: `the word of staff on the tables`
  (`one return never counts twice`, `three for two`, `twins end`, `twins that go on for ever`, -60.00 both ways, money back that is given its entry).
- **Property**: `what counts as put in is never less than what arrived`, 6 seeds of 500 histories, each a series of lists. Stricter than asked:
  what is still on its way counts as arrived. Half of the staff also give every `outside` entry they may.
- **The model and `failed_by_amount`**: `model/model.test.ts`; with the fault 46 go in where 30 were paid.
- **Timelines 1 to 6 on the real tables**: `the timelines of the money cases on the tables`; the same list twice; `a loss never outlives its money`
  (by a reading, by the list, by staff, by proven tax alone, `written off blind`).
- **At once**: the block `at once`, 50 rounds each, every round with a claim beside: two readers; a reader and staff; two of the staff and a list;
  staff and the job; two lists; a reading while a deposit ends.
- **Write-offs**: the lines A to J by staff and by the job; `said done, still on its way`; a list of 48 hours, a young reading, another day: `too_early`.
- **`tax never locks the customer's money`** and the **attack cases**: the blocks of these names. No case of `attacks/*.json` names this step.
- `nobody but applyReading stores a reading` reads the sources.

## Planted faults, and that none is left

49 different faults in `deposit-settle.ts`, one at a time, each with a run of the step's test file. Of the first 47, 41 were caught at once and six
passed: a short read allows `failed`; money back found always lowers the month; an unclear entry lowers it;
the bare balance in `applyReading`; standing losses not counted for the job; no lock in `writeOff`. Each got a test and is caught now. Two more were
planted after that and also passed at first, no lock in `applyReading` and none in `applyTransfers`: caught now. After the last run the script compared
the file's sha256 with the one before: equal.

## The review of TADMS18d, "For TADMS20d", point by point

1. Taken in: a pair whose row has the id is written only when its `net_minor` is null and `entryColumns` brings one. The model still stores
   `outOfCenterMinor` as `movedMinor`: the same count by `sizeOf`, and `model/world.ts`, which is not this step's, computes our cost from it.
2. Taken in: never `done` to `done` with an entry that brings no amount.
3. Taken in: `applyReading` uses exactly these three, after the look at the older reading and at `suspended`.
4. Taken in: a loss and its reversal go through one function with `lowerBase`; the entries are matched on the locked rows.
5. Taken in: only for a row `failed` before `balance_read_at`, and for a new `outside` transfer back.
6. For the caller (20c, 21): read the balance when money back is found. It stands at the head of the file.
7. Taken in: `matchTransfers` never answers such a pair, `maySettle` compares amounts and times.
8. Taken in, and the finding is closed: money back whose amount with tax is 0 (or above 0) is handled as an entry of an unclear type. It ends no deposit,
   becomes a row that has not come back, and staff settle it.
9. `writeOff` looks the account up before it locks; `settleDeposit` finds it by the deposit. `applyReading` and `applyTransfers` get it from the job, which
   takes it from the tenant's own account row.
10. Taken in (`ourCostMinor`).
11. Nothing of it is this step's.

Its findings: the entry with 0 is mended (8); `seen_minor` stays open for 20c and 21 (6); the third is a note.

Rule 14: nothing generic is built here, so nothing was searched; used what exists: `deposit-store`, `deposit-match`, `deposit-gap`, `deposit-loss`,
`deposit-amount`, `look-times`, `localDay` of `@erp/money`, `fast-check` (installed). Nothing copied, no package added.

Deviations: seven, the first is the one to look at.
- **`done` for money in waits longer than 5 days in one case.** The brief says "from 5 days after `sent_at`, because `ended_at` has to mean that nothing is
  on its way". With 5 days alone that is not so when another deposit was ended by an entry that may be this one's: the money of that other one may
  still be on its way, and no row says so. The model found it (`two deposits of one amount in doubt`, count `left`: 0 more might lie there by our word while 30
  were coming). So the 5 days also run from each tied deposit that holds an entry and ended 5 minutes or later after it was sent. One that ended sooner
  ended by the answer of its call and has arrived, so the way out for twins that go on for ever stays open (test of that name).
- `settleDeposit` takes `timeZone` too: the month of the money that moved needs it when staff settle an unclear entry.
- `planTransfers` is exported besides the names of the contract (pure: what a list writes); the property test plays 3,000 histories with it.
- An unclear entry of money in that staff call `failed` lowers the figures of the month like money back that is found; the brief names only the latter.
  Else what never was put in would stay in the base and loosen the month's limit.
- Tax that is proven lowers `out_minor` and the base also when the deposit is younger than the last reading (the brief's letter): the strict side, the month's
  room is smaller by that tax until the next month.
- `writeOff` with `amountMinor` null and nothing allowed answers `ok` with `writtenMinor` 0 and writes nothing; an amount of 0 or below throws.
- The brief's list of parts was read from the files themselves, not by `tadm-checks.mjs part` and `req`: the lock was held by a full run for 50 minutes.

Also changed: packages/server/src/advertising/managed/deposit-store.ts (the word `export` before `accountOf`: `settleDeposit` gets only the deposit's id, and no other file reads the table), packages/server/test/advertising/managed/model/random.ts (`books.staff` has one argument less: when nothing can move any more is said by the rule now; the constant for it is gone)

Provides: packages/server/src/advertising/managed/deposit-settle.ts:
- `class ForeignEntry extends Error`
- `applyReading(tx, input: ReadingInput): Promise<{ written: boolean; reversedMinor: number }>`
- `applyTransfers(tx, { accountId, externalId, currency, timeZone, entries, spentMinor, askedAt, long, now }): Promise<{ done: string[]; outside: string[]; ourCostMinor: number; reversedMinor: number }>`; `done`: every deposit
  of ours that ended or got its entry or its proof, for the audit; `outside`: the new rows, for the task; `ourCostMinor`: of the whole account afterwards
- `planTransfers(externalId, rows, { entries, askedAt, long }): { pairs: { row, entry, netMinor }[]; outside: TransferEntry[] }`, pure
- `listedFrom(rows, depositId): string`, pure; throws for a deposit that is not money in that was sent
- `type SettleRefusal`, `interface Word`, `type Refused`, `type Settled<T>`
- `maySettle(account, word & { now }): Settled<{ ok: true }>`, pure; of `account` it reads the rows and `transfersLongReadAt` alone
- `settleDeposit(tx, { word, spentMinor, timeZone, note, now }): Promise<Settled<{ ok: true; reversedMinor: number }>>`
- `type WriteOffReading`, `writeOffReading(account, { by, timeZone, now }): WriteOffReading | null`, pure
- `writeOffRoom(account, { reading, spentThroughMinor, spentMinor }): number`, pure
- `writeOff(tx, { accountId, amountMinor, spentThrough, spentMinor, by, timeZone, note, now }): Promise<{ ok: true; writtenMinor } | { ok: false; why: 'too_much' | 'too_early'; allowedMinor }>`
- `correctLosses(tx, { accountId, spentMinor, balanceMinor, unreadSince, now }): Promise<number>`
- of deposit-store.ts: `accountOf(tx, depositId): Promise<string | null>`

Skipped: none. The full `pnpm verify` and the line for it are the orchestrator's.

Lines for docs/DECISIONS.md:
- TADMS20d: staff may call money in `done` 5 days after it was sent, and not before 5 days after each tied deposit was sent that an entry ended later than the answer of its call: that entry may be this deposit's, and then the money of the other one is still on its way. The letter of the brief (5 days after its own `sent_at`) let `leftMinor` say that nothing more could lie there while money was coming.
- TADMS20d: an entry of money back whose amount with tax is not below 0 is taken as one of an unclear type: it ends no deposit back, stands as `outside` that has not come back, and staff settle it.
- TADMS20d: an unclear entry of money in that staff call no transfer lowers `out_minor` and the base of the month by its amount, by the time it moved, as money back that is found does.
- TADMS20d: `settleDeposit` has `timeZone` in its input, and `planTransfers` is exported besides the names of contract section 7.

Lines for autobuild/FINDINGS.md:
- TADMS20d (closes the finding of the review of TADMS18d on an entry of money back with 0): mended in `planTransfers`, test `money back of which nothing came to us ends no deposit back`.
- TADMS20d (open, money, low; for TADMS19b, 20c and 21): a deposit in that TikTok's answer calls `done` counts as arrived at once, by `gapReading` and by the rule above. Should such money really move up to 5 days later, a reading in between shows a gap. The last balance guards the write-off, but not when that money arrived and was spent within the last day before it, while no figure shows it. Whether TikTok answers so early is not known.
- TADMS20d (open, for TADMS20c and TADMS21): read the balance in the same run when `applyTransfers` or `settleDeposit` found money back, before `deposit_outside` is judged: until then `seen_minor` may still hold it.
- TADMS20d (note, for the orchestrator): agents of several lanes share one scratch folder. A script of lane 5 replaced one of mine of the same name (`faults.py`). I then wrote that file back with its content unchanged and started it once by mistake; it stopped at its first line on an unknown argument, before it touched lane 5. A folder for each lane avoids this.

Verify: exit 0 in 2751 s (2562 test files, 113022 tests)
