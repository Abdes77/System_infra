# TADMS20a · The list of transfers and money in doubt: the rules

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1242. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1242`.
- Beside: one at a time of TADMS01a, TADMS03, TADMS04, TADMS13a, TADMS18b, TADMS05, TADMS06a, TADMS11a, TADMS12a, TADMS13b. Beside a
  database step (TADMS03, TADMS04, TADMS05): no full run while that one is open (contract section 3).

## Outcome

An entry of TikTok's list is given to exactly one of our deposits or to none, and a transfer without an answer is called failed only
when silence, time and the balance all speak for it.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- with `req`: Q41.1242, Q41.1282 (the timelines)
- section 7 of the contract file, `deposit-match.ts`; `packages/server/src/advertising/managed/{deposit-amount,look-times}.ts`
- autobuild/specs/part-41/NOTES.md, the entry "TADM's spec after its second check"

## Owns

- `packages/server/src/advertising/managed/deposit-match.ts`
- `packages/server/test/advertising/managed/deposit-match.test.ts`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `matchTransfers` in the order of the entries' time, each entry to one row, each row to one entry, by the three rules of Q41.1242
  in their order: by `transactionId`; else by amount and direction among the rows without an id that are `sending`, `unknown` or
  `done` and were sent at most 10 minutes **after** the entry's time; else, only when there is none, `failed` by `silence` or
  `staff`, sent at most 35 days before the entry. Never a row that is `failed` by `answer`, `ready`, a `loss` or `outside`.
- Amounts match when `deltaMinor` or `outOfCenterMinor` of the entry equals the row's `deltaMinor`. Nearest by time; the same
  distance: the older row, then the lower id, so that the answer does not depend on the order of the input.
- The input is a complete read. Entries of another account are dropped by the caller; one that slips in throws.
- `judgeDoubt`: `silence` only after at least three complete reads, the last 24 hours after `sentAt` without the paused time, and no
  reading of the balance since that speaks for the transfer; `ask_staff` when time and reads are there but the balance speaks for
  it; else `wait`.
- `readListFrom`: 48 hours before the last complete read, 35 days back once a week; null dates: 35 days.

## Done when

- `deposit-match.test.ts`: every sentence of Q41.1242 on matching and doubt; timelines 1, 2 and 3; two entries of one amount within
  ten minutes; an entry with tax; an entry that arrives 75 hours late
- properties, seeded: no row and no entry twice; the result is the same for every order of the input; a second call after the
  matches are stored matches nothing new
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/deposit-match.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS20a`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS20a` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- Reading the list and storing the result (TADMS20c).

## Review

By an agent that did not see the work, on Opus at high effort. Construct the first version's failure (a refused transfer, then one
of the same amount) and three more of its kind. Shuffle the input. A reviewer does not run the full `pnpm verify` (contract section
1).
