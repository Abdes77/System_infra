# Plan review of track T14P

Three read-only critics read `autobuild/PLANNING.md`, the spec, design part 14, the plan and the
briefs, and looked for problems only:

- completeness and architecture: `fable` at `high`;
- step design: `opus` at `high`;
- model, effort and cost: `opus` at `high`.

The coordinator merged their findings into six MUST items and nine SHOULD items. All fifteen
were applied in round 1. One was applied in a different form (item 8; see below).

After round 1 the plan has 7 steps; the first plan had 6. The spec's "Rates and exact
conversion" was split into a tests-only step (T14PS02) and a build step (T14PS03), and the later
steps were renumbered in build order. `node autobuild/ab.mjs validate`: valid, no errors, two
warnings (answered below).

## Round 1

| # | Finding | Outcome |
| --- | --- | --- |
| 1 | `models` without `fable` | Applied: `["haiku","sonnet","opus"]`. Fable builds nothing (CHAIN.md), no step touches isolation, sign-in or permissions, and a retry ladder or a third review must stop at opus (precedent: T01C, T07B). |
| 2 | Answer both validate warnings | Applied: section "Warnings" below. |
| 3 | `CURRENCY_CODES` source, edition, fallback, XTS/XXX | Applied in T14PS01. The planner fetched the source: list one at `https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml`, edition 2026-09-17, 178 distinct codes. Without `XTS` and `XXX` that leaves 176. The fallback set (Node 22's `Intl.supportedValuesOf('currency')` minus `ANG`, `BGN`, `CUC`, `HRK`, `SLL`, `ZWL`, plus the 20 funds, metal and unit codes) was compared with that edition: equal, 176 codes. The brief gives the expected report line. XTS/XXX are left out (settled, recorded in DECISIONS by T14PS01). The digits facts add `UYI: 0`. On Node 22.23 the map has 42 codes over the union of the list and `Intl`. The tests cover `isCurrency('XTS')` and `isCurrency('XXX')`, both false. |
| 4 | T14PS06/T14PS07 "added lines only" diff base | Applied: T14PS07 diffs against `git log -1 --format=%H --grep='^T14PS06: '` (`${base:-HEAD}`), so its reviewer can still correct a line the builder added. |
| 5 | Acceptance: main's readings from git, one KM1 row, BLOCKED on retry, timeout | Applied in T14PS06. Main's readings come from `git show HEAD:autobuild/kpi.json`, and the date from `git log -1 --format=%cs -- autobuild/kpi.json`. A KM1 row is added only when none exists, and a check requires exactly one. A retry whose earlier gate failure lies in code the step may not change writes `STATUS: BLOCKED` at once. The `accept:run` check has `timeout_s` 2400 ("about 15 minutes"). |
| 6 | T14PS01 checks must not pass on Intl-at-runtime code | Applied: `Intl` is refused in the code of `currencies.ts` (comments removed first). A `node -e` spot check covers digits for `JPY` 0, `CLF` 4, `UYW` 4, `UYI` 0, `IQD` 0, `SLL` 0 (in the map), `KWD` 3, `BHD` 3, `ZZZ` 2. It also covers members (`CLF`, `UYW`, `UYI`, `XAU`, `XDR`, `VED`, `VES`, `XCG`, `ZWG`, `SLE`), non-members (`XTS`, `XXX`, `HRK`, `ANG`, `BGN`, `CUC`, `SLL`, `ZWL`, `usd`) and a size of 170 to 185 codes. |
| 7 | Split the conversion step into frozen tests and a cheaper build | Applied. **T14PS02** (kind `test`, opus/high, `skip_verify`, review opus/high) writes `convert-cases.ts`, `reference.ts`, `generate.ts`, `table.test.ts` (reference against the table, passes now), `convert.test.ts`, `convert.node.test.ts`, `generated.test.ts`, `rates.test.ts`. Its checks: `table.test.ts`, `biome check` of the test folder (parse and format), table shape, 2,000 deterministic generated cases with at least 1,500 numbers, the environment comment, no `BigInt`/`src` in the reference side, and no `src/rates.ts`/`convert.ts` yet. **T14PS03** (sonnet/high, review opus/medium) implements `rates.ts` and `convert.ts` with every T14PS02 file protected. The rest was renumbered (see "Deviations"). |
| 8 | KM1 proof by counts | Applied with one change. T14PS03 and T14PS06 run vitest's JSON reporter on `convert.test.ts` and `convert.node.test.ts` into `.tmp/t14p-km1.json`. A `node -e` then requires every test passed, the same count in both files, and each count at least the rows of the four tables. `GENERATED_COUNT = 2000` lives in `test/generate.ts`, not in the test file. `generated.test.ts` imports and asserts it, and the plan checks it with `node -e`. A test file cannot be imported by plain `node` (it loads vitest and `src`), so the constant sits where a command can read it. |
| 9 | Reviews | Applied: T14PS04 (picking and totals) review opus/high, re-deriving every expected amount; T14PS07 (documents) review opus/medium. |
| 10 | Hand-value checks | Applied. Every value was first computed by the planner with Node 22.23. **T14PS04:** a manual reversed rate beats an ecb direct one on the same day, the latest day wins, and no candidate gives `null`. `isStale` is false at 7 days and true at 8. `sum` of USD 1000, EUR 500 at 1.1 and SEK 300 without a rate gives [USD 1550, SEK 300], used [EUR], missing [SEK]. `rateOf` is asked only for EUR and SEK. `avg` gives [USD 85, SEK 7], and the target-only `avg` without count throws `TypeError`. **T14PS05:** `fiscalYearOf(7,'2026-08-10')`, `(3,'2028-03-01')` ending `2029-02-28`, `(3,'2028-02-29')`, `(1,'2026-12-31')`; eight `localDay` instants around midnight at the four 2026 changes in Stockholm and New York; `isTimeZone` for `+01:00`, `UTC`, `Asia/Kolkata`, `Mars/Olympus`. A mock implementation passed every check; a wrong one failed it. |
| 11 | `avg` needs `count` and `sum` on every entry that enters the average | Applied in T14PS04, target included. The target-only case without `count` is in the tests and in the hand-value check. |
| 12 | Grep checks and comments | Applied by stripping. Every ban check removes comments first (`perl -0pe 's{/\*.*?\*/}{}gs; s{//[^\n]*}{}g'`). It fails when the file is missing, and fails when the word appears in code. Tried on a mock. |
| 13 | Protection versus DECISIONS lines | Applied: wholesale `docs` protection was replaced by the specific documents (`docs/contracts`, `design`, `plan`, ARCHITECTURE, BUILD_REPORT, HUMAN_TODO, KPI_LOG, acceptance, README, HOWTO, RUNBOOK, REQUIREMENTS, OPEN_QUESTIONS). Build steps may add lines at the end of `docs/DECISIONS.md` (RULES rule 1), under `## Final build, track T14P`, and repeat them under `Settled details:` in their report. T14PS01 also protects `tools/verify.mjs` and the checks it does not own (index, imports, lib, pins, licences, selftest, run, fixtures, tests), `tools/accept`, `tools/kpi`, `tools/db` and `tools/contract-pending.json`. From T14PS03 on, `tools` is protected entirely. T14PS04 and T14PS05 protect `convert-run.ts` with the other T14PS02 files. |
| 14 | Acceptance gathers settled details | Applied: T14PS06 reads the briefs ("Interfaces"), reports and reviews of T14PS01 to T14PS05 and docs/DECISIONS.md. It lists every settled rule with its step, marked "recorded" or "missing", at least the XTS/XXX choice, the list's source and edition, any digits exception and the refused-rate `RangeError`. T14PS07 adds the missing ones. |
| 15 | K3, K4, K5, K7 | Applied: four plan KPIs with target "unchanged (not run: ...)", and four rows in the measures table of T14PS07 with "not run: no migration, no online step, no store or provisioning change, nothing imports `@erp/money`; main's reading stands". The BUILD_REPORT check requires `K3` to `K7`. |

## Warnings of `node autobuild/ab.mjs validate`

- **No step of kind `harden`.** The track is a pure library: no tenant data, no table, no
  procedure, no route, no outside input, no secret and no dependency. Nothing in the app imports
  it yet. The risks that matter are wrong arithmetic and a widened import surface. Both are
  covered by frozen tests, the reference, the hand-value checks, the import test and the
  dependency-cruiser check. The security review belongs to T14E, which first exposes the
  functions through procedures.
- **The last step is kind `docs`, not `accept`.** `autobuild/CHAIN.md` (track session, step 3)
  puts the refresh of the documents after the acceptance run, and the spec's outline does the
  same. The acceptance run is T14PS06 (kind `accept`). T14PS07 writes the documents from its
  readings and changes no code.

## Deviations

- **Step ids differ from the spec's outline.** The spec's T14PS02 ("Rates and exact
  conversion") is now T14PS02 (tests only) plus T14PS03 (code). The spec's T14PS03 to T14PS06
  are T14PS04 to T14PS07. Requirements are traced by `covers` in `plan.json`: Q14.1–Q14.2
  T14PS01, Q14.3–Q14.4 T14PS02/T14PS03, Q14.5–Q14.6 T14PS04, Q14.7 T14PS05, Q14.8 T14PS07,
  and T14PS06 covers Q14.1–Q14.7. T14PS07 records the renumbering in docs/DECISIONS.md and in
  the step table of the build report.
- **The KM1 reading goes into a docs/KPI_LOG.md row**, written by T14PS06, as well as the step
  report the spec names, so `node tools/checks/kpi-log.mjs KM1` can check it.
- **docs/DECISIONS.md is written.** The spec's documents step names ARCHITECTURE, BUILD_REPORT
  and HUMAN_TODO only. The decisions taken by default and the rules settled in the build also go
  into docs/DECISIONS.md (PLANNING.md section 2; RULES rule 1).
- **The layout check counts differ from the spec.** It holds 15 packages before this track
  (`formula` of T07B is merged), and 16 after it.
- **Digits test scope.** It covers the union of `CURRENCY_CODES`, `Intl.supportedValuesOf('currency')`
  and the map's keys, not only `CURRENCY_CODES`. Withdrawn codes `Intl` still knows (`SLL` with
  0 digits) may sit in stored data (design D6). This is stricter than the spec.
- **Rules the design leaves open are settled in the briefs** and recorded in DECISIONS:
  - XTS/XXX are left out of `CURRENCY_CODES`;
  - `convertAmount` throws `RangeError` for a refused rate;
  - ties in `pickRate` keep array order;
  - the `convertEntries` `TypeError` and the Σ count 0 rule;
  - the refusals of `fiscalYearOf`;
  - `isTimeZone` refuses offsets such as `+01:00`.
- **The spec's T14PS05 "Proven by the test" becomes more.** T14PS05 also reruns the fiscal test
  under `TZ=Pacific/Kiritimati`, to prove the result does not depend on the process time zone.
