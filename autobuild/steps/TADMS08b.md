# TADMS08b · The simulated platforms: TikTok's money

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1280. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1280`.
- Beside: one at a time of TADMS07, TADMS11b, TADMS12b.

## Outcome

A TikTok Business Center with its accounts, balances, transfers and their list can be played, with every way in which money is late,
kept, doubled or listed later.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- with `req`: Q41.1280, Q41.1242, Q41.1243
- docs/research/advertising-managed-tiktok.md (TADMS01a)
- `packages/server/test/advertising/managed/sim/` (TADMS08a), `packages/server/src/advertising/managed/{extras,deposit-match}.ts`

## Owns

- `packages/server/test/advertising/managed/sim/`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `readBalance`, `moveBalance`, `listTransfers`, `transferRoom`, `closeAccount`, `listTrades` of TikTok, through a simulated wire
  and simulated `ManagedExtras`.
- Traits: review and rejection; a transfer that arrives up to 5 days after a lost answer, or is listed late; the smallest amount; 3
  hours without spending before money goes back; a suspended account that keeps 10 %, lifted later; tax taken from the balance; a
  transfer made by hand; a Business Center without money; a payment portfolio; closing with `failed_infos`, final, balance back by
  itself; a closed account that can no longer be read; linked TikTok accounts of other tenants in one list; figures up to 24 hours
  late.
- The truth for tests: what really arrived, what was really spent, per tenant.

## Done when

- one test per trait, on and off
- money is neither made nor lost: Business Center, accounts, spent and kept add up after each of 200 seeded histories
- the tests of TADMS08a pass unchanged
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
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
