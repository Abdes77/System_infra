# Track TADN: shared contract of the steps

Read with `autobuild/SPEC.md`. The spec holds the formulas, tables and limits; this file fixes what
more than one step must agree on. Where the two disagree the spec wins. No step edits this file, the
briefs or `autobuild/steps/tadn-checks.mjs`. `PKG` is `packages/ads-signals`.

On 21 December 2026 the planning agent ran every table row of the spec against a throw-away
implementation of these formulas: all of them came out as written. So when a row fails, look for the
difference in the code first.

## 1. Internal functions of `src`

Not exported from `src/index.ts`. Later steps use them and do not write a second copy. Every file of `src`
and `test` that is no `*.test.ts` must load by plain `node` with type stripping (the gate and the golden
file do that): relative imports end in `.ts`, types come by `import type`, no `enum`, no `namespace`, no
parameter properties.

| File | Function | What it does |
| --- | --- | --- |
| `check.ts` (S01) | `fail(fn, path): never` | throws `new TypeError(`${fn}: ${path}`)`, nothing else in the message |
| | `objectAt(fn, path, value)` | the value as `Record<string, unknown>`; refuses `null`, arrays and non-objects |
| | `wholeAt(fn, path, value, min, max): number` | a whole number from min to max, both included |
| | `finiteAt(fn, path, value, min, max): number` | a finite number from min to max, both included |
| | `insideAt(fn, path, value, low, high): number` | a finite number above low and below high (only `alpha`) |
| | `dayAt(fn, path, value): string`, `idAt(fn, path, value): string` | a day, an id |
| | `seriesAt(fn, value): CheckedDay[]` | checks `series`, returns new rows sorted by `day`; `CheckedDay` is `DayPoint` with `n`, its day number |
| | `paramsAt(fn, p)` | `DEFAULTS[fn]` when `p` is `undefined`, else a checked new object with the members typed; holds the range table of Q41.202 |
| | `LIMIT` (10^12), `MAX_ROWS` (4,000), `MAX_ITEMS` (1,000) | |
| `number.ts` (S01) | `round6(x)`, `compareText(a, b)` (−1, 0 or 1 by `<` and `>`), `addWhole(fn, path, a, b)` (a sum of whole numbers; above `MAX_SAFE_INTEGER` it calls `fail`) | |
| `number.ts` (S05) | `twoShareZ(a: Trial, b: Trial): { z; rateA; rateB; pooled }` | Q41.208, unrounded; the callers make sure that tries are at least 1 |
| `day.ts` (S01) | `isDay(text): boolean`, `dayNumber(day): number` | Q41.203 points 1 and 5 |

`wholeAt`, `finiteAt` and `insideAt` return `value + 0`, so that an input of `-0` goes on as `0` and no
result can be `-0`.

`src/index.ts` names every export in an `export { … } from` or `export type { … } from` clause (no
`export *`, no declaration). Values: `DEFAULTS` (S01), `totals`, `rates`, `smoothedRate`, `pacing`,
`waste` (S03), `anomaly`, `fatigue`, `compareRates` (S05), `splitBudget` (S06). Types (all S01,
from `types.ts`): `DayPoint`, `Series`, `Totals`, `Rates`, `PacingInput`, `Pacing`, `WasteInput`,
`Metric`, `Verdict`, `Trial`, `SplitItem`.

## 2. Details settled here

The spec leaves these open. The step that builds one writes it to `docs/DECISIONS.md`.

1. **A quotient that is not finite.** A fraction such as 5e-324 leads is allowed, so a division can
   overflow. In `rates` that member is `null`, as for a divisor of 0. In `smoothedRate` it throws at
   `tries`.
2. **Two-share z.** z is 0 also when the root itself is 0 (p̂ so small that the product vanishes).
   `difference` is 0 when p̂ is 0.
3. **`compareRates`:** "hits together" adds the hits after they were cut to the tries, and the sum
   passes `round6` before it is compared with `minHits`.
4. **`splitBudget`:** an item with 0 clicks has score 0 (never 0 × infinity). Shares are compared raw,
   without `round6`, in the floor loop, in the order of step 5 and with f; the spec names every place
   that rounds.
5. **`splitBudget`:** the locked items are added up only after all items, `totalMinor` and `p` passed
   their own checks.
6. **`anomaly`:** in the rule for a MAD of 0, |x − median| and median / 2 both pass `round6`. The row of
   `day` itself and later rows are never points.
7. **`fatigue`:** the drop is judged on the returned numbers: `recentRate <= round6((1 − drop) ×
   beforeRate)`, both rates already rounded. z comes from the unrounded shares.
8. **`pacing`:** `ratio` is spent / expected with the unrounded expected value; a limit of 0 never
   divides.

## 3. Refusals: order and path

A function checks its arguments in the order of its signature, `p` last. Inside an object the members
are checked in the order of the contract; inside an array the elements in the order of the input, and
the path holds the input's index. The first bad value is reported. Paths by argument name:

| Function | Paths |
| --- | --- |
| `totals` | `series`, `series.id`, `series.days` (no array, or over 4,000 rows), `series.days[i]`, `series.days[i].day` (bad day, or the later one of two equal days), `series.days[i].spendMinor` … `.valueMinor`; `from`; `to`; `from` again when `from` is after `to` |
| `rates` | `t`, `t.spendMinor`, `.impressions`, `.clicks`, `.leads`, `.customers`, `.valueMinor`, `t.days` |
| `smoothedRate` | `hits`, `tries`, `priorRate`, `weight` |
| `pacing` | `input`, `input.limitMinor`, `.spentMinor`, `.dayOfMonth` (1 to 31), `.daysInMonth`, `.dayOfMonth` again when above `daysInMonth`, `.currentDailyMinor`; `p…` |
| `waste` | `input`, `input.spendMinor`, `.leads`, `.targetCostMinor`; `p…` |
| `anomaly` | `series…` as above; `metric`; `day`; `p…` |
| `fatigue` | `series…`; `today`; `p…` |
| `compareRates` | `a`, `a.tries`, `a.hits`, `b`, `b.tries`, `b.hits`; `days`; `p…` |
| `splitBudget` | `items` (no array, or over 1,000), `items[i]`, `.id` (bad, or the later one of two equal ids), `.dailyMinor`, `.minMinor`, `.maxMinor`, `.minMinor` again when above `maxMinor`, `.locked` (a boolean), `.clicks`, `.leads`, `.customers`, `.spendMinor`; `totalMinor`; `p…`; `totalMinor` again when the locked items pass it |

`p…` is `p` (no object), then `p.<member>` in the order of the table of Q41.202 (missing or out of
range; `minPoints` at most `window`, `maxDays` at least `minDays`), then `p.<name>` of an unknown member
(the first one by `compareText`). `null` for `p` is refused at `p`.

`addWhole` above `MAX_SAFE_INTEGER` cannot be reached through a public function (4,000 rows and 1,000
items of 10^12 stay below it), so only the `basics` tests of S01 cover it.

## 4. Case files and their runner (S02, S02b)

- `test/cases/<function>.ts`, one per function (S02: `totals`, `rates`, `smoothedRate`, `pacing`, `waste`;
  S02b: `anomaly`, `fatigue`, `compareRates`, `splitBudget`), each exporting `const CASES: Case[]`; pure
  data plus small builders, no import of `src` (types included), loadable by plain `node`.
- `test/cases/types.ts`: `interface Case { name: string; args: unknown[]; result?: unknown; throws?: string }`
  with exactly one of `result` and `throws`; `throws` is the whole message
  (`'anomaly: series.days[3].clicks'`). Names are unique in a file.
- `test/cases-run.ts`: `registerCases(fn, cases, windowType: 'object' | 'undefined')`. For each case one
  test whose title is exactly the case's name (the gate looks every name up): it asserts
  `typeof window === windowType`, freezes the arguments deeply, and compares with `toStrictEqual` (which
  tells `-0` from `0`) or checks that a `TypeError` with exactly that message is thrown.
- `test/reference.ts`: `REFERENCE: Record<string, (args: unknown[], result: unknown) => string[] | null>`, one
  entry per function: the disagreements (empty when right), or `null` for "not checked". It never imports
  `src`. S02 writes the first five entries, S02b the other four.
  - a number agrees with the exact value when they differ by at most 0.5000001 × 10^-6, or by one part
    in 10^12 when that is more (a rounding tie may fall either way in the reference); the probability of
    `waste` may differ by 0.501 × 10^-6, because the library's own error goes up to 1e-9;
  - states, verdicts and `wasteful` are worked out from the **returned** rounded numbers, because
    "rounded values decide"; so is the drop of `fatigue`. `fatigue` returns no z, so that part is checked
    from the square of z; within one part in 10^6 of the threshold's square the answer is `null`;
  - `waste`: λ from 0.1 to 10^5 by the library, past the end of its table only "at least 0.9999"; λ below
    0.1 by exact fractions; λ above 10^5 is `null`.
- `test/random.ts`: `seeded(seed: number)`, the `mulberry32` of `packages/tax/test/calc-generate.ts`
  with small helpers that use whole-number steps only (section 5).
- S03, S05 and S06 register the cases of their functions in `test/<name>.test.ts` (happy-dom) and
  `test/<name>.node.test.ts` (first line `// @vitest-environment node`), with `<name>` one of `rates`
  (holds `totals`, `rates`, `smoothedRate`), `pacing`, `waste`, `anomaly`, `fatigue`, `compare`, `split`.

### When something of an earlier step is wrong

A find is repaired where it is found; it does not stop the step.

| What is wrong | S03, S05, S06 | S07 |
| --- | --- | --- |
| `src/check.ts`, `day.ts`, `number.ts` | repaired when a frozen case proves it, with a test in `basics-run.ts` and a line under `Deviations:` | as `src` below |
| another file of `src` | your own files; no others | the smallest change, plus a new case that failed before, in `test/finds.test.ts`; listed under `Finds:` |
| `test/reference.ts` | repaired, with the calculation by hand in the report under `Corrected:`; never made to check less | the same |
| `test/cases/**` | frozen; see below | frozen; new cases go to `test/finds.test.ts` |

A frozen case that contradicts the spec cannot be passed by right code. Then finish everything else,
build what the spec says, and report `STATUS: BLOCKED` with the case's name, the calculation and the
right case as text: the track session puts it in by a replan. Check the case against `test/reference.ts` and
`node autobuild/steps/tadn-checks.mjs tables <function>` first; both agreed with the spec before.
No expected value of the spec is ever changed.

The report line `Corrected:` is `Corrected: none` when nothing was.

## 5. Generated inputs, the golden file, and time

- Inputs must be the same on every machine too. `test/random.ts` and every `test/*generate*.ts` use
  `+ − × ÷ %`, `Math.floor`, `Math.imul`, `Math.min`, `Math.max` and bit operations only: no `**`,
  `Math.pow`, `Math.log`, `Math.exp`, `Math.random` and no clock. A size over several magnitudes is
  made by repeated multiplication with 10.
- `test/golden.json` is `{ "seed": 4106, "count": 10000, "blocks": [ { "<function>": "<64 hex digits>", … }, … ] }`:
  ten blocks of 1,000 cases, nine functions each. `golden-run.ts --block <0 to 9>` prints one such object.
- Vitest ends a test after 5 s and `pnpm verify` runs four workers beside typecheck, lint and check. So
  no single test of this package takes more than about 1 s alone: loops over 10,000 cases are cut into
  one test per 500 or 1,000 cases. The whole package stays under about 30 s of
  test time. Never a raised timeout, a retry, a skip or fewer cases, and no assertion on the clock.

## 6. The full `pnpm verify`

`pnpm verify` takes 1,150 to 1,370 s on this machine, more than the gate's limit. Therefore the gate
runs `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` with the step's own
checks, and the builder runs the full one (`autobuild/CHAIN_C.md` difference 8), in S01, S03, S05, S06,
S07, S08 and S09:

1. `pg_ctlcluster 16 main start` (harmless when it runs already).
2. When everything else of the step is finished, run `pnpm verify` once in the background to its end,
   with the tool's longest time limit, and wait for it.
3. After exit 0, and before any `--only` run (which empties `.tmp/verify`):
   `node autobuild/steps/tadn-checks.mjs proof <step id>`. It writes `autobuild/reports/<step id>.verify.json`:
   start, counts, and a hash of the package and the shared files. Never write that file by hand.
4. Write the line `Verify: exit 0 in <seconds> s` into the report (its own line, starting there), with
   the counts after it.
5. After that change only the report and docs/DECISIONS.md. Any change to the package or a shared file makes
   the proof invalid: run the verify again.

S02, S02b and S10 need no full run: they add only tests of a package nothing imports, or only
documents, and the next step or the closing runs it all. This is the arrangement of the track for
CLAUDE.md's "Run `pnpm verify` before you report a step": those three run the parts their brief names.

**Reviewers.** This replaces rule 4 of "Rules for reviewers" and the last item of "Done when":

- Run the step's own checks and the three `--only` phases. No full verify when you changed nothing.
- You changed files of `packages/ads-signals`: run `node autobuild/steps/tadn-checks.mjs proof <step id> --amend` as
  the last thing. It runs the package's tests and adds your version to the proof.
- You changed a file outside `packages/ads-signals` and `docs`, or in S06, S07 or S08 a generated or timed
  test (`*generate*`, `random`, `golden*`, `determinism*`, `reference.test`, `split-run`, `split.test`): run
  the full `pnpm verify`, then `proof <step id>` without `--amend`. The tool says so when it is needed.
- `autobuild/steps/tadn-checks.mjs` and `autobuild/SPEC.md` are never changed by a step. A change to either is
  a MUST finding: name it in your report and put the old content back.

**If a test outside `packages/ads-signals` fails:** nothing of this track is imported there. Write its name
into the report, rebuild the local test database once (as the postgres superuser `drop database if
exists erp_test with (force)`, then `pnpm db:setup`, `pnpm db:migrate --target test` and
`pnpm db:migrate --target split`) and run the whole verify again. Never change, skip or loosen that
test. If the second run fails too and every failing test is again outside the package, stop: report
`STATUS: BLOCKED` with the names of the tests and the results of both runs, your work finished in the tree.
The track session then uses retry or a replan. `Verify: exit 0` stands only for a run that ended so.

## 7. Records

`docs/DECISIONS.md` gets lines `- <step id>: …` in the section `## Final build, track TADN`, which S01
adds at the end of the file. Never edit another track's lines.
