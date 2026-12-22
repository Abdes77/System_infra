# TADMS18a · How much money: the rules

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1240. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1240`.
- Beside: TADMS03

## Outcome

What a TikTok account has been given, what the tenant has left, and how much may be sent are computed from our own list of deposits,
never more than was paid in, whatever is late or unknown.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.9 6.14
  7.deposit-amount 8`
- with `req`: Q41.1240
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
  by `answer` or `staff`, count nothing. A row with `transfer` false: below 0 it is **not** counted as back, above 0 it is counted
  as in (contract section 6, point 14). `added_back` leaves the losses out. The second count is `spentMinor`, the third `seenMinor`;
  the highest wins.
- `outAtReading`: the same with money in that is in doubt or `failed` by `silence` as not arrived and money back in doubt as
  returned, less the balance; so the base of a month is never too high.
- `freeMinor`: one unknown figure makes it 0; it can be below 0 when all are known. `monthMinor` can be below 0. `amountIn` answers
  no negative number.
- A balance below 0 counts as 0. Amounts beyond the safe integers throw. The sums run in `BigInt` or stay checked.
- `fast-check`: the catalog line `"fast-check": 5.0.1`, `'fast-check': '5'` in `allowedMajor`, `catalog:` in the `devDependencies`
  of `@erp/server`: as on TADY's branch, so that whoever merges second keeps one.

## Done when

- all thirty states of `money.json` pass unchanged, but for their members `back` (TADMS18b)
- properties, seeded: raising any amount in doubt never lowers `putIn` or raises `amountIn`; `putIn` never below `spentMinor`; after
  `amountIn`, `putIn` plus the costs of the others is at most what was received (I1); one row more that is `failed` by `answer`, or
  that is negative with `transfer` false, changes nothing; a gap of an old month does not lower a new month
- `pnpm check:licences` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `pnpm install --frozen-lockfile`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/deposit-amount.test.ts`, `pnpm check:licences`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS18a`
  exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a worktree (contract section 3) you do not run `save`**: the
  orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS18a --report` when your work is joined. Only when you are told
  to work on in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS18a` yourself, last, and copy its line
  `Verify: exit 0 in <s> s`

## Out of scope

- Bringing money back and losses (TADMS18b); where the figures come from (TADMS18c).

## Review

By an agent that did not see the work, on Opus at high effort. Write five histories of your own by hand in which money is late, lost
or refused, and compute `putIn` on paper before you run them. A reviewer does not run the full `pnpm verify` (contract section 1).
