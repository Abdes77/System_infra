STATUS: DONE

# TIMPD1S01b · The cases of the gate and the comparison first

Added `packages/server/test/intake/decide/cases/{gate,compare}.ts` and `suites/{gate,compare}.ts`. `suites/gate.ts` exports `gateSuite({ judgeRun })`, `suites/compare.ts` exports `compareSuite({ compareObject })`. No `gate.ts` or `compare.ts` in `src`.

Failing cases: 115, all fail with "not built yet" as the implementation, none passes. `Q40.611 judgeRun` 62 (at least 30), `Q40.612 groups` 20 (at least 10), `Q40.612 sums` 33 (at least 8). 111 fail with "not built yet"; the other 4 are the `RangeError` cases, which fail because the thrown error is no `RangeError` (the plan's check allows 5).

What S04 should know:

- Each gate case is also run with the objects in reverse order, each compare case with the rows in reverse order. Inputs are frozen.
- `rows` is handed over as a generator: it can be read once.
- `money` has one entry per id of `moneyFieldIds`, in that order, with `sums: []` when there is no amount; an amount of 0 lists its currency.
- The keys of `skipped` must come sorted (checked with `Object.keys`).
- `GATE_LIMITS` is not part of the suite's argument; a test of it, if wanted, belongs in S04's `gate.test.ts`.

## Done when

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (run one after the other): "verify: ok in 38.4 s", "verify: ok in 5.1 s", "verify: ok in 109.7 s", each exit 0.
- The plan's check "the cases fail": "115 cases, all fail as they must". Counts per title above.
- `pnpm test packages/server/test/intake/decide`: "Test Files 2 passed (2), Tests 65 passed (65)". Without a database (the plan's check with `.tmp/timpd1/plain.config.mjs`): "65 tests passed without a database".
- The plan's type check of the test folder (`pnpm exec tsc --noEmit -p .tmp/timpd1/tsconfig.json`): exit 0.
- Nothing outside "Owns" changed: the plan's checks for the ground of the track and for the unchanged cases of S01 exit 0. `git status` shows the four new files, `docs/DECISIONS.md` (two `- TIMPD1S01b:` lines) and `autobuild/state.json`, which was already modified when the step began.

No full `pnpm verify` was run: the brief says this step needs none.

## Extra check of the cases

The expected answers were written by hand from C4. Afterwards they were tried against a throw-away implementation under `.tmp` (deleted again): all 115 pass, and each of 13 variants with one wrong rule fails at least 2 cases (at-the-number instead of past it; no sum for emptied or problems; only the sum; updates or new summed; no second rule, or its 10 or its half moved; held judged before linked; sums in floating point; every row in the sums of the linked; unsorted keys).

Deviations: none.

Skipped: none.
