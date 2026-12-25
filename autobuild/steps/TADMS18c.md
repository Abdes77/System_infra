# TADMS18c · What the money rules are given

- Mark: after TADS, TADK. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1240. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1240`.

## Outcome

For a tenant and a TikTok account the inputs of the money rules are read in one place, in one transaction, and what is not known is
said to be unknown.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.10 6.14 6.17
  7.deposit-amount 8`
- with `req`: Q41.1240
- `packages/server/src/advertising/managed/deposit-amount.ts`
- `packages/server/src/advertising/limits/guard-input.ts`, `packages/server/src/advertising/funds-port.ts`,
  `packages/server/src/advertising/figures/` (what `ads_figures` holds and until when), `packages/ads/src/{funds,guard}.ts`
  (`worstCase`, `GuardInput`)

## Owns

- `packages/server/src/advertising/managed/{deposit-facts,deposit-store}.ts`
- `packages/server/test/advertising/managed/{deposit-facts,deposit-store}.test.ts`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `deposit-store.ts`: the one reader and writer of `ads_deposits` and `ads_balances`: rows as `DepositFact`, `noteReading(tx, {
  accountId, balance, room, month, askedAt })` (`nextBase` before the new `out_minor`; `min_in_minor` and `max_back_minor`;
  `balance_since_minor` of a deposit in `sending` or `unknown`, never of a `ready` one; `unreadable_since` cleared),
  `noteUnreadable`, and what a claim or an ended deposit back adds to `seen_minor`, in the transaction that causes it. An `outside`
  row never changes `seen_minor`: whether the last reading had it already is not known, the first count holds what came in, and the
  next reading puts it right.
- `deposit-facts.ts`: `moneyFacts(tx, { now })` → per managed account known spending, `cost` (Q41.1240: `spentBeforeMinor`, settled
  figures, `untilEndMinor`; never below booked or reported spending; changes in flight count), `putIn`, `received` from `view(tx)`,
  limits of this month and the next; `needOf(input, accountId)` by cutting every end day, also in `inFlight`, to the 7th day, less
  what was read on open days.
- The guard's input comes from TADS's builder and is not built a second time. One missing figure is null, never 0.

## Done when

- `deposit-facts.test.ts`: a month's turn inside the seven days; a change in flight; an account without figures makes `free` 0; two
  platforms; the same numbers as `worstCase` on five states of TADS's own expected inputs
- `deposit-store.test.ts`: the first reading of a month; a claim and a reading that overlap in both orders; `balance_since_minor`
  keeps the highest for money in and the lowest for money back, and a reading while the row is `ready` leaves it null; `ended_at`
  with every end; tenant B reads nothing of A
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadk`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/deposit-facts.test.ts packages/server/test/advertising/managed/deposit-store.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS18c`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS18c` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- Sending (TADMS19b).

## Review

By an agent that did not see the work, on Opus at high effort. Take each input away once and look at what is sent. A reviewer does
not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS00: take `instant`, `MIN_READS` and `isDayAfter` from `look-times.ts`. An instant that comes from the database must be turned into ISO text with `Z` first, or `millis` throws.
- TADMS00: `bigint` columns come as text through raw SQL; the store must turn them into numbers before `putIn`.
- TADMS00 (review): `leftMinor` counts a reading without `Z` as no proof; give it the ISO text of the stored instant.
