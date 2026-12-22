# TADMS18a · How much money: the rules

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1240. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1240`.
- Beside: one at a time of TADMS02a, TADMS01a, TADMS03, TADMS15a, TADMS04, TADMS13a, TADMS05, TADMS06a, TADMS11a, TADMS12a,
  TADMS13b. Beside a database step (TADMS03, TADMS04, TADMS05): no full run while that one is open (contract section 3).

## Outcome

What a TikTok account has been given, what the tenant has left, and how much may be sent are computed from our own list of deposits,
never more than was paid in, whatever is late or unknown.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- with `req`: Q41.1240
- section 7 of the contract file, `deposit-amount.ts`
- `packages/server/test/advertising/managed/expected/{money.json,read.ts}` (TADMS02b)
- `git show origin/claude/final-build-tady:pnpm-workspace.yaml` and `git show origin/claude/final-build-tady:tools/checks/pins.mjs`,
  the lines on `fast-check` (read only)

## Owns

- `packages/server/src/advertising/managed/deposit-amount.ts`
- `packages/server/test/advertising/managed/deposit-amount.test.ts`
- `fast-check`, one line each: `pnpm-workspace.yaml`, `tools/checks/pins.mjs`, `packages/server/package.json`, `pnpm-lock.yaml`

## Do not change

- `packages/server/test/advertising/managed/expected`: protected in this step. When it is wrong, report `STATUS: BLOCKED` with what
  is wrong.
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- The signatures of section 7, the rules of Q41.1240.
- `putIn`, the first count: in: `done`, `sending`, `unknown`, and `failed` by `silence`, with the higher of `deltaMinor` and
  `movedMinor`; back: only `done`, with the smaller; losses that stand are taken off with their exact amount. `ready`, and `failed`
  by `answer` or `staff`, count nothing. `added_back` leaves the losses out. The second count is `spentMinor`, the third
  `seenMinor`; the highest wins.
- `outAtReading`: the same with money in that is in doubt or `failed` by `silence` as not arrived and money back in doubt as
  returned, less the balance; so the base of a month is never too high.
- `freeMinor`: one unknown figure makes it 0; it can be below 0 when all are known. `monthMinor` can be below 0. `amountIn` answers
  no negative number.
- A balance below 0 counts as 0. Amounts beyond the safe integers throw. The sums run in `BigInt` or stay checked.
- `fast-check`: the catalog line `"fast-check": 5.0.1`, `'fast-check': '5'` in `allowedMajor`, `catalog:` in the `devDependencies`
  of `@erp/server`: as on TADY's branch, so that whoever merges second keeps one.

## Done when

- all thirty states of `money.json` pass unchanged
- properties, seeded: raising any amount in doubt never lowers `putIn` or raises `amountIn`; `putIn` never below `spentMinor`; after
  `amountIn`, `putIn` plus the costs of the others is at most what was received (I1); one row more that is `failed` by `answer`
  changes nothing; a gap of an old month does not lower a new month
- `pnpm check:licences` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/deposit-amount.test.ts`, `pnpm
  install --frozen-lockfile`, `pnpm check:licences`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS18a`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS18a` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- Bringing money back and losses (TADMS18b); where the figures come from (TADMS18c).

## Review

By an agent that did not see the work, on Opus at high effort. Write five histories of your own by hand in which money is late, lost
or refused, and compute `putIn` on paper before you run them. A reviewer does not run the full `pnpm verify` (contract section 1).
