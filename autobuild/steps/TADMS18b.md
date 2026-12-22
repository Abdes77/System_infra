# TADMS18b · Money back and losses: the rules

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1243. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1243`.
- Beside: TADMS05a

## Outcome

How much is asked back, how much may be written off as our loss, when a written-off amount is taken back because the money appeared,
and what may still lie at a closed account are fixed as rules that can be checked without a platform.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.14
  7.deposit-amount 7.deposit-loss 8`
- with `req`: Q41.1243, Q41.1202 (the deletion), Q41.1253
- `packages/server/src/advertising/managed/deposit-amount.ts` (TADMS18a)
- `packages/server/test/advertising/managed/{expected/money.json,attacks/money-4.json,attacks/money-6.json}`

## Owns

- `packages/server/src/advertising/managed/deposit-loss.ts`
- `packages/server/test/advertising/managed/deposit-loss.test.ts`

## Do not change

- `packages/server/test/advertising/managed/expected`: protected in this step. When it is wrong, report `STATUS: BLOCKED` with what
  is wrong.
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `amountBack`: `all` is the balance, `lower` as much as the lower of `month` and `free` is below 0, `amount` what staff named; each
  at most the balance and `maxBackMinor` (null: the balance alone). When it may be asked (paused, 3 hours, 3 idle days) is
  TADMS21's.
- `lossRoom`: deposits in less deposits back, known spending and balance, never below 0; losses themselves are not part of it. Which
  rows count as in and back: as in `putIn`, `transfer` false included, here and in `leftMinor`, so that a loss never exceeds what
  the first count holds.
- `lossToReverse`: what the standing losses are above `lossRoom` now. Applied after each reading and each deposit back that is
  found, it is 0 the second time.
- `leftMinor`: `putIn` with the losses added back, above known spending; 0 only when a balance of 0 was read after the last deposit
  ended **and** after the last pause **and** no deposit in is `sending`, `unknown` or `failed` by `silence`. In every other case the
  difference, also when it cannot be known for certain.

## Done when

- every `back` of `money.json` passes unchanged; `deposit-loss.test.ts`: each sentence of Q41.1243 on amounts and of Q41.1202 on
  what may lie there has a case; the losses of timelines 4 and 6
- properties, seeded: losses never above `lossRoom` after a reversal; writing off and reversing by the same amount restores `putIn`;
  `leftMinor` 0 only with the three conditions or when nothing was put in above spending
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/deposit-loss.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS18b`
  exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a worktree (contract section 3) you do not run `save`**: the
  orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS18b --report` when your work is joined. Only when you are told
  to work on in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS18b` yourself, last, and copy its line
  `Verify: exit 0 in <s> s`

## Out of scope

- The claim, the tasks and the procedures (TADMS21, TADMS23b, TADMS27).

## Review

By an agent that did not see the work, on Opus at high effort. Find a history in which a loss stands although its money was seen
again, and one in which the customer pays for a loss of ours. A reviewer does not run the full `pnpm verify` (contract section 1).
