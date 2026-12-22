STATUS: DONE

The expected answers of `totals`, `rates`, `smoothedRate`, `pacing` and `waste` are written down as 556
cases (183 results, 373 refusals) and checked by `test/reference.ts`, which calculates another way than
the spec's formulas. The case runner and the seeded generator are there for S02b and the later steps.
No function of `src` is called by any file of this step.

This is attempt 2. The gate refused attempt 1 only because its report had no line starting with `Limits:`;
that report is no longer in the tree, so this one is new. The case files, the runner, the generator, the
reference and the DECISIONS lines are as attempt 1 left them: I read them against the spec and the
contract, found nothing to repair and changed none of them.

## Done when

- `node autobuild/steps/tadn-checks.mjs cases totals rates smoothedRate pacing waste`: exit 0,
  `tadn-checks cases: ok, 556 cases hold every row and refusal path`
- `node autobuild/steps/tadn-checks.mjs tests cases.test.ts:5 cases.node.test.ts:5`: exit 0,
  `tadn-checks tests: ok, 368 tests of packages/ads-signals`. Of these 68 are this step's, 34 under
  happy-dom and the same 34 under node.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
  (`verify: ok in 0.4 s`, answered from the cache of an equal tree; `ok in 2.7 s`; `ok in 49.1 s`)
- The lines `Limits:`, `Corrected:` and `Rule 14:` are below.
- No full `pnpm verify` was run (contract section 6: S02 needs none).

Further proof, not in the repository: a throw-away implementation of the spec's formulas on top of the
checks of `src/check.ts`, kept outside the repository, gave all 556 cases exactly (deep strict equality,
or a `TypeError` with exactly that message). So right code can pass these frozen cases.

## Limits

Limits: each limit of Q41.202 and Q41.203 that concerns these functions, with the cases that hold it. The
names stand in `test/cases/<function>.ts` with the function's name before them. A script checked that every
name below exists and is a result or a refusal as the column says. The sum above `MAX_SAFE_INTEGER` is
left out (contract section 3).

`totals`

| Limit | Accepted, with its result | Refused, with its message |
| --- | --- | --- |
| money, `impressions`, `clicks`: from 0 | a row of zeros is a day too | spendMinor of -1; impressions of -1; clicks of -1; valueMinor of -1 |
| the same: to 10^12 | 10^12 in every figure | spendMinor of 10^12 + 1; impressions of 10^12 + 1; clicks of 10^12 + 1; valueMinor of 10^12 + 1 |
| `leads`, `customers`: from 0 | a row of zeros is a day too | leads of the last number below 0; customers of the last number below 0 |
| the same: to 10^12 | 10^12 in every figure | leads of the next number above 10^12; customers of the next number above 10^12 |
| a day exists in the calendar | 29 February of leap years | a row with 29 February of a common year as its day; a row with 29 February of 2100 as its day; from is 29 February of a common year; to is 29 February of a common year |
| a year from 1970 | the first and the last day there is | a row with the last day of 1969 as its day; from is the last day of 1969; to is the last day of 1969 |
| a year of four digits | the first and the last day there is | a row with a year of five digits as its day; from is a year of five digits; to is a year of five digits |
| two rows of one day | from and to may be one day | the later of two equal days, by the order of the input; spec row 5 |
| at most 4,000 rows | 4,000 rows of 10^12 | 4,001 rows |
| `from` not after `to` | from and to may be one day | from one day after to |
| `id` from 1 character (every other case has the id `s`) | no row at all | an empty id |
| `id` to 200 characters | an id of 200 characters | an id of 201 characters |

`rates`

| Limit | Accepted, with its result | Refused, with its message |
| --- | --- | --- |
| whole members and `days`: from 0 | spec row 2 | spendMinor of -1; impressions of -1; clicks of -1; valueMinor of -1; days of -1 |
| `leads`, `customers`: from 0 | spec row 2 | leads of the last number below 0; customers of the last number below 0 |
| all seven: to `MAX_SAFE_INTEGER` | MAX_SAFE_INTEGER in every member | spendMinor of MAX_SAFE_INTEGER + 1; impressions of MAX_SAFE_INTEGER + 1; clicks of MAX_SAFE_INTEGER + 1; valueMinor of MAX_SAFE_INTEGER + 1; days of MAX_SAFE_INTEGER + 1; leads of MAX_SAFE_INTEGER + 1; customers of MAX_SAFE_INTEGER + 1 |

`smoothedRate`

| Limit | Accepted, with its result | Refused, with its message |
| --- | --- | --- |
| `hits` from 0 | no hits | hits is the last number below 0 |
| `hits` to 10^12 | hits of 10^12 | hits is the next number above 10^12 |
| `tries` from 0 | spec row 2 | tries is the last number below 0 |
| `tries` to 10^12 | tries of 10^12 | tries is the next number above 10^12 |
| `priorRate` from 0 | more hits than tries | priorRate is the last number below 0 |
| `priorRate` to 10^12 | a prior rate of 10^12 | priorRate is the next number above 10^12 |
| `weight` from 0 | without a weight the plain share | weight is the last number below 0 |
| `weight` to 10^12 | a weight of 10^12 | weight is the next number above 10^12 |
| a finite quotient (contract section 2, point 1) | the largest power of 2 that is finite: 1 / 2^-1023 | just past the finite numbers: 1 / 2^-1025 |

`pacing`

| Limit | Accepted, with its result | Refused, with its message |
| --- | --- | --- |
| three amounts from 0 | spec row 10 | limitMinor of -1; spentMinor of -1; currentDailyMinor of -1 |
| three amounts to 10^12 | 10^12 in every amount | limitMinor of 10^12 + 1; spentMinor of 10^12 + 1; currentDailyMinor of 10^12 + 1 |
| `daysInMonth` from 28 | day 1 of 28 | daysInMonth of 27 |
| `daysInMonth` to 31 | day 1 of 31 | daysInMonth of 32 |
| `dayOfMonth` from 1 | day 1 of 28 | dayOfMonth of 0 |
| `dayOfMonth` to 31 | spec row 8 | dayOfMonth of 32 |
| `dayOfMonth` to `daysInMonth` | day 28 of 28; the last day of 30 with money left | day 29 of 28; spec row 12 |
| `p.under` from 0 | a lower threshold of 0: nothing is under | p.under of the last number below 0 |
| `p.under` to 1 | both thresholds 1, a ratio of 1 | p.under of the next number above 1 |
| `p.over` from 1 | both thresholds 1, a ratio of 1 | p.over of the last number below 1 |
| `p.over` to 100 | an upper threshold of 100, a ratio of 100 | p.over of the next number above 100 |
| `p` absent or the whole set | spec row 2; the default written out | p without a member; spec row 13; an unknown member of p |

`waste`

| Limit | Accepted, with its result | Refused, with its message |
| --- | --- | --- |
| `spendMinor` from 0 | spec row 13 | spendMinor of -1 |
| `spendMinor` to 10^12 | 10^12 spent at a target of 10^12, one lead | spendMinor of 10^12 + 1 |
| `leads` from 0 | spec row 1 | leads of the last number below 0 |
| `leads` to 10^12 | 10^12 leads | leads of the next number above 10^12 |
| `targetCostMinor` from 1 | a target of 1 | targetCostMinor of 0 |
| `targetCostMinor` to 10^12 | a target of 10^12, 1 spent | targetCostMinor of 10^12 + 1 |
| `p.alpha` above 0 | the smallest alpha rounds to 0 | p.alpha of 0 |
| `p.alpha` below 1 | the largest alpha rounds to 1 | p.alpha of 1 |
| `p.tolerance` from 0.5 | a tolerance of 0.5 | p.tolerance of the last number below 0.5 |
| `p.tolerance` to 100 | a tolerance of 100 | p.tolerance of the next number above 100 |
| `p.minSpendMinor` from 0 | a least spending of 0 | p.minSpendMinor of -1 |
| `p.minSpendMinor` to 10^12 | a least spending of 10^12 | p.minSpendMinor of 10^12 + 1 |
| `p` absent or the whole set | spec row 1; the default written out | p without a member; an unknown member of p |

Values that are no number at all (`NaN`, infinite, `null`, `undefined`, a text) are refused in every numeric
member and argument, and parts in every whole-number member.

## Answers the reference leaves open

Four `waste` cases lie above λ = 10^5, where the reference answers `null` for the probability (it still
checks `expected` and `wasteful`); the tests print their names. By hand, with the normal
approximation and its first correction, P(n) ≈ Φ(z) − φ(z)(z² − 1) / (6√λ), z = (n + 0.5 − λ) / √λ:

| Case | z | Φ(z) | correction | sum | in the case |
| --- | ---: | ---: | ---: | ---: | ---: |
| 100,000.1 expected, 100,000 come | 0.0012649 | 0.5005046 | +0.0002103 | 0.5007149 | 0.500715 |
| 1,000,000 expected, 998,354 come | −1.6455 | 0.0499334 | −0.0000293 | 0.0499041 | 0.049904 |
| 1,000,000 expected, 998,355 come | −1.6445 | 0.0500365 | −0.0000293 | 0.0500072 | 0.050007 |

The fourth, "the most that can be expected" (λ = 10^12 / (1 × 0.5) = 2 × 10^12, no lead), is
e^(−2 × 10^12), which rounds to 0. A sum with 40 decimal digits (Python `decimal`) gives 0.500714887,
0.049904029 and 0.050007148 for the first three.

Three cases have more leads than the library's table reaches ("far more leads than expected", "10^12
leads", "a probability of 1 is below no alpha"; all λ = 10). There the reference only asks for at least
0.9999, as the contract says; the same sum gives 1 to all six decimals.

Corrected: none. No value of the spec was contradicted.

Rule 14: the statistics come from `simple-statistics` 8.0.0 (ISC, installed by S01, development only),
the package the brief names, so the npm registry was not searched again. It is imported in
`test/reference.ts`; nothing was copied from it. Fractions are own `bigint` code, as the brief asks.
`mulberry32` in `test/random.ts` is the repository's own (`packages/tax/test/calc-generate.ts`). No file
from outside the repository was copied.

Deviations: none from the outcome. Choices made, each with a `- TADNS02:` line in `docs/DECISIONS.md`:

- `registerCases` takes the function itself as `fn`, not its name.
- The two test files import the case lists statically (`pnpm check` refuses a computed `import()`), so
  S02b adds its four imports in both files as well as its entries in `REFERENCE`.
- The reference is stricter than asked: unrounded figures, `-0`, and missing or extra members are faults.
- "Wrong by one unit or one state" is tested on the members of every checked result, not on two
  picked ones.

Note on the machine: while collecting the printed names I once started the whole vitest suite by a wrong
flag and stopped it after about two and a half minutes. It changed nothing in the working tree. It may have left
rows in the local test database; if a database test fails oddly later, rebuild that database as contract
section 6 describes.

Skipped: none. No live check, screen or key belongs to this step.
