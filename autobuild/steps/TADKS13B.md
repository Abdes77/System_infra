# TADKS13B · Room in time

## Outcome

`guardChanges` is clearly under its 5 ms, and the package's tests have room for the steps to come. No answer, case, seed,
count or assertion is different.

## Read

- autobuild/steps/TADK-common.md ("Time" above all)
- autobuild/SPEC.md lines 698 to 700 (Q41.132)
- autobuild/reports/TADKS12.md, TADKS13.md and TADKS13A.md: the lines `Speed:` and `Mended:`
- packages/ads/src/spend.ts, src/guard.ts, src/calendar.ts; the slowest test files (below)

## Owns

- packages/ads/src/spend.ts, src/item.ts, src/guard.ts, src/funds.ts, src/watch.ts, src/calendar.ts, src/convert.ts:
  speed only
- packages/ads/test/**/*.ts: speed only; docs/DECISIONS.md (new lines, see TADK-common.md)

## Do not change

- packages/ads/test/fixtures/**, test/reference/** in what it answers, test/imports.test.ts, package.json, tsconfig.json,
  any other package, any configuration of the tests
- any exported shape, any answer

## Interfaces

- **First write the answers down.** Before the first change, save under `.tmp/tadk/` the `JSON.stringify` of the answers of
  `guardChanges`, `watchSpend`, `worstCase` and `itemAfter` for at least 5,000 generated inputs with fixed seeds (the
  generators of `test/guard-inputs.ts`, `test/watch-inputs.ts`, `test/spend-items.ts`; broken inputs and month ends
  among them) and for every fixed case. After the last change compare byte for byte. The script is not kept.
- **Measure, then change**: `node --cpu-prof`. The planner's profile: about a fifth of the time went into reading and checking
  an account again (`readAccount`, `isSoundAccount`, `bookOf`), which `openBook` and every `figuresOf` do anew though only
  one item changed; `tooOld` walks all days for every change; `raises` works out an item twice more. What belongs to
  the account and not to the change is worked out once per call.
- Anything kept in memory beyond one call has a bound and changes no result; an input is never used as a key that a
  caller could change afterwards.
- **Tests.** The slowest at the review of TADKS13, in seconds of one processor: guard-limits 3.2, guard-broken 3.1,
  guard-order 2.9, worst-case 2.9, spend-same 2.9, diff-apply-2 2.7, diff-apply 2.5, diff-create 2.3, spend-properties 2.3,
  diff-apply-3 2.2, watch 2.1, watch-broken 2.1. Allowed: a formatter, an input or a stringified answer made once;
  text compared before objects; a file split so that three workers are evenly full. Not allowed: fewer runs,
  another seed, a weaker comparison, a skipped or merged case. Each file changed gets its line `Mended: <file>: slower than
  needed: <what>`.

## Done when

- `node autobuild/steps/tadk-checks.mjs speed 4` passes (one month and two months)
- `node autobuild/steps/tadk-checks.mjs time 15` passes in three runs in a row (17 s was the limit before; the later
  steps keep theirs)
- the report line `Same answers: ` gives the number of inputs compared per function, all equal byte for byte
- the report line `Tests: ` gives, for each changed test file, seconds before and after and, before and after, its number of
  tests and the runs of each `fc.assert` (`git diff` shows no `numRuns`, seed or `expect` removed)
- `... run spend item guard watch`, `... spot spend item guard watch turns`, `... kept spend item guard watch`, `... exports
  TADKS13B` and `... hardlimit` pass; the number of tests of the package is not lower than before
- `pnpm test packages/ads/`, typecheck, lint and check pass; the report lines of TADK-common.md

## Out of scope

- Any rule. A mistake you find is mended only as TADK-common.md says, in a commit-ready change of its own with a test.

**Fable owed**: independent review that no answer and no test changed (money): the reviewer makes own inputs and compares the
code before this step with the code after it.
