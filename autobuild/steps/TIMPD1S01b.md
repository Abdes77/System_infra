# TIMPD1S01b · The cases of the gate and the comparison first

## Outcome

The rules of design D13 and 5.4, with the corrections of the design review, exist as test cases before `judgeRun` and `compareObject` are written.
TIMPD1S04 builds against them and may not change them. The cases are written from the design and the contract, by hand: never from an
implementation.

## Read

- autobuild/steps/TIMPD1-CONTRACT.md: C1, C2, C3 (from `GateObjectCounts` on), C4 (`judgeRun`, `compareObject`), C7 points 6, 8 and 11
- autobuild/SPEC.md, "Corrections of the design review"
- docs/design/part-40-changes.md: D13, D14, 5.4
- autobuild/steps/TIMPD1S01.md, "How the cases fail first", and as the pattern to follow
  packages/server/test/intake/decide/suites/candidates.ts with cases/candidates.ts

## Owns

- packages/server/test/intake/decide/cases/gate.ts, cases/compare.ts, suites/gate.ts, suites/compare.ts (new)
- docs/DECISIONS.md: `- TIMPD1S01b:` lines at the end of the section `## Final build, track TIMPD1`, only for a decision of your own

## Do not change

- S01's files (types.ts, fixtures/, the other cases and suites, fixtures.test.ts, pure.test.ts) and everything else outside "Owns". If a type
  does not fit a case, report `STATUS: BLOCKED` with the case. `gate.ts` and `compare.ts` of `src` are not made here, not even as a stub.

## Interfaces

- `suites/gate.ts` exports `gateSuite({ judgeRun })`, `suites/compare.ts` exports `compareSuite({ compareObject })`; the implementation is called only inside
  `it`, no test may pass without it, and nothing is skipped.
- `describe` titles, letter by letter, with the least number of tests: `Q40.611 judgeRun` (30), `Q40.612 groups` (10), `Q40.612 sums` (8).
- `judgeRun` cases: each number and share of C4 at its edge and one past it, in both directions (exactly 200; 201 with exactly a
  quarter; 201 just over a quarter; the same for 50 and a tenth, 500 and a quarter, 50 and a fifth, 20,000); the second rule for emptied values at both its edges: 9 of 9 goes, 10 of
  10 stops, 10 of 20 (exactly half) goes, 10 of 19 stops, 11 of 21 stops, and the same through the sum of two objects (the edge at 50 needs 100 values or
  more, or the second rule answers first); no links at all; 20 records of
  20 changed, new and with problems and 9 values of 20 emptied, which goes; two objects each under a number whose sum is over it (stops for emptied values
  and problems, goes for updates and new); a small emptied object beside a large healthy one; all five reasons at once, in order.
- `compareObject` cases: a row that fits several groups is counted once, in the first group of design 5.4's order, for each pair of groups; `link:
  'away'` is `notHere`, also when held or with a skip reason; `unexplained` 0, 1 (a row in no group),
  1 (the reader counted a row more than it handed over), and negative; the reasons sorted; two currencies; equal sums; a difference with
  and without an open field; a skipped row with an amount; amounts whose sums pass 2^53 and differ by 1, which do not agree
  though the shown numbers may be equal, and the same sums equal; no money fields; 11 money fields.
- Expected answers are whole objects compared with `toEqual`, written as data in `cases/`, each with a name that says the rule and the edge.

## How to work

Slow commands finish sooner **without dropping any test or check**: independent parts (typecheck, lint, check, this track's tests) run at
the same time in one call, as far as 4 CPUs and 15 GB bear it; this step needs no full `pnpm verify`; a script that checks or
measures finishes in about a minute unless a reliable answer needs longer; the speed test (Q40.614) never runs beside other heavy work.
Contract C1, "Time", has the commands. Stop only processes you started.

## Done when

- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0 (the gate runs the three side by side)
- the plan's check "the cases fail": both suites run against functions that throw; at least 48 tests, all fail, none passes; the report has under `Failing cases:` the count per title
- `pnpm test packages/server/test/intake/decide` still passes, also without a database
- the plan's type check of the test folder passes; nothing outside "Owns" changed

This step needs no full `pnpm verify`: it adds tests only, and its gate runs every phase of verify that can see them.

## Out of scope

- `judgeRun` and `compareObject` (S04), the speed test (S04).
