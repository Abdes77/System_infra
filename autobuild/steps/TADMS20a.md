# TADMS20a · Doubt: the list of transfers, a lost transfer, a lost account

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1224, Q41.1242. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1224 Q41.1242`.
- Beside: TADMS04

## Outcome

An entry of TikTok's list is given to exactly one of our deposits or to none; a transfer without an answer is called failed only
when silence, time and the balance all speak for it; and an account is asked for again only when nothing speaks for its being there.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.14
  7.look-times 7.account-doubt 7.deposit-match 7.deposit-amount 8`
- with `req`: Q41.1224, Q41.1242, Q41.1282 (the timelines)
- `packages/server/src/advertising/managed/deposit-amount.ts`
- `grep "^- TADM.s spec after its second check" autobuild/specs/part-41/NOTES.md`

## Owns

- `packages/server/src/advertising/managed/{look-times,account-doubt,deposit-match}.ts`
- `packages/server/test/advertising/managed/{look-times,account-doubt,deposit-match}.test.ts`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `nextLookAt` answers the next planned look after `now`; `pausedSeconds` (a seal, a stop of the manager, a key switched off) move
  every look back by that much.
- `judgeSearch` in this order: hits whose name ends with exactly ` [<marker>]`; one with the right currency is `ours`; several: the
  one with a route, else the lowest id **as a number of any length** (`BigInt`), the others in `others`; the right marker with
  another currency is `other_currency`. None: `again` only after at least three complete reads, the last at least 24 hours after
  `sentAt` without the paused time; after the third attempt `too_many_attempts`; no complete read at all in 24 allowed hours:
  `ask_staff`; everything else `wait`. A read that broke off counts for nothing.
- `matchTransfers(accountId, rows, entries)`: `accountId` is the one asked for, an entry of another throws. In the order of the
  entries' time, each entry to one row, each row to one entry: (1) by `transactionId`, **against every row**, also `outside`, so
  that an entry stored before is recognised and not inserted twice; (2) by amount and direction among the rows without an id that
  are `sending`, `unknown` or `done` and were sent at most 10 minutes **after** the entry's time; (3) only when there is none of
  these, `failed` by `silence` or `staff`, sent at most 35 days before the entry.
- For (2) and (3) only: never an entry with `transfer: false` (it goes to `outside` unless (1) knows it); never a row that is
  `failed` by `answer`, `ready`, a `loss` or `outside`.
- Amounts match when `deltaMinor` or `outOfCenterMinor` of the entry equals the row's `deltaMinor`. Nearest by time; the same
  distance: the older row, then the lower id, so that the answer does not depend on the order of the input.
- **Differs from the spec, for money back in (2):** a `done` row without an id is taken before any row that is `sending` or
  `unknown`; "nearest" applies within each group. Else an entry between two transfers back of one amount could confirm the one that
  never happened, and both would count as returned. For money in the nearest row stays right: every such row counts in `putIn`
  whichever is matched. One line for `docs/DECISIONS.md`.
- `judgeDoubt`: a balance since then that speaks for the transfer and time and reads enough: `ask_staff`; at least three complete
  reads, the last 24 allowed hours after `sentAt`, and no such balance: `silence`; **24 allowed hours with fewer than three complete
  reads: `ask_staff`**; else `wait`.
- `readListFrom`: 48 hours before the last complete read, 35 days back once a week; null instants: 35 days.

## Done when

- `look-times.test.ts`: every step, a late look, a pause of 48 hours in the middle
- `account-doubt.test.ts`: every sentence of Q41.1224; two complete reads and a day; three reads within an hour; ids of 20 digits; a
  name with the marker in the middle
- `deposit-match.test.ts`: every sentence of Q41.1242 on matching and doubt; the entries of timelines 1, 2 and 3; two entries of one
  amount within ten minutes; tax; an entry 75 hours late; `transfer: false` with the amount of an open row; an `outside` entry read
  a second time; a list with only foreign entries throws; two complete reads in 24 hours give `ask_staff`; **back 50 `done` without
  an id at 10:00, back 50 `unknown` at 10:05, an entry of -50 at 10:03: the `done` row gets it, `putIn` does not fall**; the mirror
  for money in: whichever of the two rows is matched, `putIn` is the same before and after
- properties, seeded: no row and no entry twice; the same result for every order of the input; a second call after the matches are
  stored matches nothing new
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/look-times.test.ts
  packages/server/test/advertising/managed/account-doubt.test.ts packages/server/test/advertising/managed/deposit-match.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS20a`
  exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a worktree (contract section 3) you do not run `save`**: the
  orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS20a --report` when your work is joined. Only when you are told
  to work on in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS20a` yourself, last, and copy its line
  `Verify: exit 0 in <s> s`

## Out of scope

- Reading lists, recording, tasks (TADMS15b for accounts, TADMS20c for money).

## Review

By an agent that did not see the work, on Opus at high effort. Construct the first version's failure (a refused transfer, then one
of the same amount) and three more of its kind; shuffle the input. Find an input of `judgeSearch` that answers `again` although the
account may exist. A reviewer does not run the full `pnpm verify` (contract section 1).
