# TADMS08b · The simulated platforms: TikTok's money

- Mark: after TADS, TADH, TADT. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts.
  Read the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1280. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1280`.

## Outcome

A TikTok Business Center with its accounts, balances, transfers and their list can be played, with every way in which money is late,
kept, doubled or listed later.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.13 6.14
  6.22 7.extras 8`
- with `req`: Q41.1280, Q41.1242, Q41.1243
- docs/research/advertising-managed-tiktok.md (TADMS01a)
- `packages/server/test/advertising/managed/sim/` (TADMS08a), `packages/server/src/advertising/managed/{extras,deposit-match}.ts`

## Owns

- `packages/server/test/advertising/managed/sim/`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `readBalance`, `moveBalance`, `listTransfers`, `transferRoom`, `closeAccount`, `listTrades`, `listLinkedIdentities` of TikTok,
  through a simulated wire and simulated `ManagedExtras`. The requests have the hosts, paths and places of ids of TikTok's real
  ones, so that they pass TADH's table (TADMS07b); a test sends each through the real `sendManager`.
- Traits: review and rejection; a transfer that arrives up to 5 days after a lost answer, or is listed late; the smallest amount; 3
  hours without spending before money goes back; a suspended account that keeps 10 %, lifted later; tax taken from the balance; a
  transfer made by hand; an entry of an unclear type; a Business Center without money; a payment portfolio; closing with
  `failed_infos`, final, balance back by itself; a closed account that can no longer be read; the list of linked TikTok accounts
  shows every account linked to our Business Center, of all tenants, whichever advertising account asks; figures up to 24 hours
  late.
- More traits (contract section 6, points 31, 34 and 35): tax by day also after the last pause and after the month's turn, and on
  top of a transfer; a linked TikTok account that is private or lost a scope and so is missing from the list; a wire that takes
  wrong `currencyDigits`.
- The truth for tests: what really arrived, what was really spent, per tenant.

## Done when

- one test per trait, on and off
- money is neither made nor lost: Business Center, accounts, spent and kept add up after each of 200 seeded histories
- the tests of TADMS08a pass unchanged
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh tadt`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/sim`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS08b`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS08b` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- The pace (TADMS30a).

## Review

By an agent that did not see the work, on Opus at high effort. Compare with TADMS01a's document line by line. Look for a trait that
is on by name only. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS01a (review): the simulated TikTok list needs a `DECREASE_BALANCE` that is no transfer, and money back at a closing under `DECREASE_BALANCE`, `REFUND` and `RETURN_OF_REMAINING_BUDGET`: no page says which of them it is.
