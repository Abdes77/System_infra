# TADMS18e · What a week and an account can cost

- **Built as a part of the step TADMS25a** (contract section 1): every command, `scope`, `save` and the report carry that id.
- Mark: second free half (contract section 6, point 29). It uses TADK, which is in `main`, and nothing of TADS or TADY: no name,
  table, function, port, job or simulator of theirs is used, copied, stubbed or guessed. A step that finds it needs one:
  `STATUS: BLOCKED` with the name.
- Requirements: Q41.1240. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1240`.
- Beside: wave 4 (contract section 6, point 29)

## Outcome

From the guard's own input it is known what the running campaigns of one account can cost in seven days, and what an account can
cost in all, and one unknown figure makes the answer unknown.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.29
  7.deposit-need 7.deposit-amount 8`
- `packages/ads/src/{guard,funds,spend,change,item}.ts`: `GuardInput`, `worstCase`, `itemAfter`
- `packages/ads/test/{guard-inputs,month-inputs,plans}.ts` (inputs to copy the form of)
- `packages/server/src/advertising/managed/deposit-amount.ts`

## Owns

- `packages/server/src/advertising/managed/deposit-need.ts`
- `packages/server/test/advertising/managed/deposit-need.test.ts`

## Do not change

- `autobuild/` but for your report; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the
  report says so (`Also changed:`). In a lane your lines for `docs/DECISIONS.md` and `autobuild/FINDINGS.md` stand in the
  report.

## Interfaces and what is settled

- `needOf(input, accountId)`: `worstCase` of the input with every end day of that account cut to the 7th day in the account's
  zone, today counted, **also in `inFlight`** (a change that moves an end day, and a campaign that a change makes);
  `untilEndMinor`, less what was already read on days that are not settled, never below 0. An end day before the 7th stays; a
  campaign without an end day is cut too. Null when `worstCase` is null for the account.
- `costOf(input, accountId, bookedMinor)`: `spentBeforeMinor`, the figures of settled days and `untilEndMinor`, never below
  `bookedMinor`. Null when a part is unknown.
- The input is TADS's to build (`buildGuardInput`, TADMS18c); here it is an argument of the kernel's type, changed in a copy
  only. The kernel does not say which day is settled: the first open day follows from
  `CAPABILITIES[platform].spend.settleHours`, `figuresReadAt` and the account's zone, in one function here, and `packages/ads`
  is not changed. For an account alone in its input it must agree with `fundsNeededMinor` of `guardChanges`: 300 inputs show it.

## Done when

- `deposit-need.test.ts`: a month's turn inside the seven days; an end day on the 6th, 7th and 8th day; a budget raised, an end
  day moved and a campaign made in flight; a paused campaign; two accounts in Kiritimati and Pago Pago at one instant
- figures of today that were read lower the need, those of a settled day do not; an unknown budget and an account that is not in
  the input answer null
- properties, seeded: `needOf` is never above `costOf` without what was spent; a later end day never lowers either; the input is
  the same afterwards
- attack cases: another account's campaign never counts; the ids of two accounts swapped in `inFlight`; a figure of 10^15
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadk`, `node
  autobuild/steps/tadm-checks.mjs apart`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs
  tests packages/server/test/advertising/managed/deposit-need.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope
  TADMS18e` exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a lane (contract section 3) you do not run `save`**:
  the orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS18e --report` when your work is joined. Only when you
  are told to work in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS18e` yourself, last, and copy
  its line `Verify: exit 0 in <s> s`

## Out of scope

- Building the input (TADS, TADMS18c). Sending (TADMS19b).

## Review

By an agent that did not see the work, on Fable at high effort (contract section 1). Compute one week with a change in flight on
paper. Find a campaign that can spend on day three and is not in the need. A reviewer does not run the full `pnpm verify`
(contract section 1).
