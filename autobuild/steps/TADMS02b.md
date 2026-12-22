# TADMS02b · Expected results: which accounts, how much money

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1217, Q41.1240, Q41.1282. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1217 Q41.1240
  Q41.1282`.
- Beside: one at a time of TADMS02a, TADMS01a, TADMS03, TADMS15a, TADMS04, TADMS13a, TADMS05, TADMS06a, TADMS11a, TADMS12a. Beside a
  database step (TADMS03, TADMS04, TADMS05): no full run while that one is open (contract section 3).

## Outcome

Twelve tenants with the accounts that must be opened for them, thirty states of the money with the amounts that must move, and six
timelines are written down with their results, worked out by hand from the spec and not by our code.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- section 7 of the contract file (the names of the amounts)
- with `req`: Q41.1217, Q41.1220 (the reasons), Q41.1240 to Q41.1243, Q41.1282 (the six timelines)
- autobuild/specs/part-41/NOTES.md, the entry "TADM's spec after its second check" (what was wrong in the first version)

## Owns

- `packages/server/test/advertising/managed/expected/`
- `packages/server/test/advertising/managed/attacks/money-*.json`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `expected/choice.json`: 12 tenants, each `{ id, why, given, expect }`. `given`: state of the tenant, `only`, the provider's list
  or null and since when, per platform whether it can be opened, its request (state, reason, waiting since, asked by hand, barred),
  a managed or connected account. `expect`: state per platform, the list to open, `places`, `filled`, which are passed over, the
  need `platform_not_possible` and the task `nothing_to_open`. Among them, with the next answer after the change: Google full for a
  month; `opening.google` set after Microsoft was opened; a manager that must sign in again while an account is `made`; a connected
  account; a request that ends (`left`) instead of a second account.
- `expected/money.json`: 30 states, each with the members of section 7 as `given` and `putIn`, `free`, `month`, `in` (`amountIn`),
  `held` and, where one is due, `back` as `expect`, and a `why` that shows the sum. Among them: the worked states of Q41.1240 ("The
  other platforms must see the money too": Google may still cost 100 and not 200; TikTok may start again with a worst case of 200;
  TikTok alone with 100), a month's turn with a base and without one, an old gap of tax, a deposit in each state and with each
  `failedHow`, a deposit back in doubt, `movedMinor` that differs from `deltaMinor` both ways, a loss and its reversal, a figure
  unknown, a balance below 0, a result under the smallest amount with and without room, an amount seen that no row explains.
- `attacks/money-1.json` to `money-6.json`: the six fixed timelines of Q41.1282, each `{ id, title, steps: [...], expect }`, one
  event per step (paid, in with its answer, spent, reported, back, suspended, written off, list entry, reading, force, closed,
  deleted) with its hour, and after each step the `putIn` that must hold; `expect` holds what really left. One currency, whole minor
  units.
- `expected/read.ts`: types and readers `choiceCases()`, `moneyStates()`, `moneyTimelines()`, which check the form.
- A state in which the spec allows two results is not a case: write it under `Open points:` with both.

## Done when

- `expected.test.ts`: form, unique ids, 12, 30 and 6 entries, every amount a safe integer, each `why` filled
- the report names for each of the points above the case that holds it, and has `Open points:`
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/expected/expected.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS02b`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS02b` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`, `Open points:`

## Out of scope

- The rules themselves (TADMS13b, TADMS18a, TADMS18b).
- What the kernel answers as worst case: here it is a given number.

## Review

By an agent that did not see the work, on Opus at high effort. Work out ten of the thirty states and all six timelines yourself from
the spec before you look at the results. A wrong expected number is copied into everything that follows. A reviewer does not run the
full `pnpm verify` (contract section 1).
