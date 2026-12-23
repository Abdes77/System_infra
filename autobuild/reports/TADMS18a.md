STATUS: DONE

# TADMS18a · How much money: the rules

Second builder of a side-by-side pair (TADM-contract section 3): the work is uncommitted in this worktree; no `save`, no KPI, no full
`pnpm verify`. Each run below started while no `tools/verify.mjs` of the other builder was running.

## Done when

- All thirty states of `money.json` pass unchanged but for their members `back`, and the seeded properties (amounts in doubt, never
  below the spending, I1, a refused or non-transfer row, the gap of an old month):
  `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/deposit-amount.test.ts` -> `Tests 44 passed
  (44)`, `tadm-checks tests: ok`, exit 0. `expected/` is unchanged.
- `pnpm check:licences` -> `licences ok: 811 packages`, exit 0.
- `node autobuild/steps/tadm-checks.mjs free` -> `free: 5 files read`, `tadm-checks free: ok`, exit 0.
- `node autobuild/steps/tadm-checks.mjs contract` -> `contract: 2 copies`, ok, exit 0.
- `pnpm install --frozen-lockfile` -> `Lockfile is up to date`, exit 0.
- `node tools/verify.mjs --only typecheck` -> `verify: ok in 36.3 s`, exit 0.
- `node tools/verify.mjs --only lint` -> `verify: ok in 5.0 s`, exit 0 (`biome check` of the two new files alone: no finding).
- `node tools/verify.mjs --only check` -> `verify: ok in 89.1 s`, exit 0.
- `node autobuild/steps/tadm-checks.mjs scope TADMS18a` -> `tadm-checks scope: ok`, exit 0.

`attacks --step TADMS18a` was also tried and is not among the step's commands: no attack case names this step, and the check fails
with "holds no case" when none is asked for.

Rule 14: the rules are our own product logic (which of our rows counts), so no package was searched for them; sums use `BigInt`.
`fast-check` 5.0.1 (MIT, development only) with `pure-rand` 8.4.2 (MIT) added as the brief says. Nothing copied.

Deviations: none from the signatures of section 7. Choices where the text leaves room are in the lines for docs/DECISIONS.md below.

Also changed: none beyond "Owns". The comment line in `tools/checks/pins.mjs` and `pnpm-workspace.yaml` is copied word for word from
`origin/claude/final-build-tady`, so that the two merge; it names TADY's test folder.

Provides: (`packages/server/src/advertising/managed/deposit-amount.ts`)
- `interface DepositFact`, `interface AccountMoney`, `interface MonthBase` (as in contract section 7)
- `putIn(a: AccountMoney, how?: { losses: 'stand' | 'added_back' }): number`
- `unexplained(a: AccountMoney): number`
- `seenAtReading(input: { spentMinor: number; balanceMinor: number }): number`
- `outAtReading(a: AccountMoney, balanceMinor: number): number` (does not read `a.seenMinor`)
- `nextBase(old: MonthBase, reading: { month: string; outMinor: number }): MonthBase`
- `freeMinor(input: { receivedMinor: number | null; costs: readonly (number | null)[]; putIns: readonly (number | null)[] }): number`
- `monthMinor(input: { limitMinor; nextLimitMinor: number | null; figuresMonthMinor; putInMinor; balanceMinor; baseMinor: number | null; spentBeforeMonthMinor }): number`
- `amountIn(input: { needMinor: number | null; balanceMinor; monthMinor; freeMinor; minInMinor: number | null }): { deltaMinor: number; small: boolean }`
- `heldMinor(input: { putInMinor: number; spentMinor: number; untilEndMinor: number | null }): number`
- All throw `RangeError` for a fraction or a value beyond the safe integers.

Lines for docs/DECISIONS.md:
- TADMS18a: `outAtReading` takes as third count the one of the reading itself (spending plus balance), not the kept `seenMinor`, which still holds claims in doubt and would make the base of a month too high.
- TADMS18a: at a reading "in doubt" is `sending` or `unknown`; money in that is `failed` by `silence` has not arrived, money back that is `failed` by `silence` has not returned.
- TADMS18a: a row of cause `loss` counts only when `done`, with its exact `delta_minor`, whatever its `is_transfer`.
- TADMS18a: `nextBase` never moves the base for a month that is not later than the one kept.

Skipped: none

Verify: exit 0 in 1194 s (1554 test files, 59485 tests)
