# TADKS13B · Room in time

## Outcome

`guardChanges` is clearly under its 5 ms, and the package's tests have room for the steps to come. No answer, case, seed,
count or assertion is different.

## Read

- autobuild/steps/TADK-common.md ("Time" above all)
- autobuild/SPEC.md lines 722 to 724 (Q41.132)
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
- **What is done already.** TADKS13A and its review took the guard to 3.6 ms, kept the clock of an account and made most of the
  slow test files and `test/reference/spend.ts` cheaper. **What is left** (report of TADKS13A): `figuresOf`, `openBook` and `tooOld`
  read an account again though only one item changed; `raises` works an item out twice more. `node --cpu-prof` first. A
  faster guard also makes the tests faster: about half of their time asks it.
- Anything kept in memory beyond one call has a bound and changes no result; an input is never used as a key that a
  caller could change afterwards.
- **Tests: where the time is.** 48 s of one processor on three workers, 15.9 to 19.2 s of wall time by the machine's mood.
  In seconds at the slow end: months-guard 3.3, guard-order 3.2, guard-limits 3.1, months 2.7, months-watch 2.7, guard-broken
  2.7, worst-case 2.5, diff-create 2.5, spend-same 2.4, months-same 2.4, diff-apply 2.2, diff-apply-2 2.2, watch-broken 2.1,
  watch 2.1, plan-shape 2.1, calendar 1.9. **Aim at a median of 14 s, the gate asks 15.** From 16 that is about 6 s of one
  processor, some 12 %: the nine files that ask the guard hold about 24 s, so a guard a fifth faster gives about half of it,
  the generators and comparisons of the same files the rest. If 15 cannot be had with the same cases, seeds and counts,
  report the seconds reached, what each further second would cost, and `STATUS: BLOCKED`; do not give up a case.
  Allowed: a formatter, an input or a stringified answer made once;
  text compared before objects; a file split so that three workers are evenly full. Not allowed: fewer runs,
  another seed, a weaker comparison, a skipped or merged case. Each file changed gets its line `Mended: <file>: slower than
  needed: <what>`. A change of `test/reference/*.ts` for speed alone gets `Reference faster: <file>: <what>`:
  `... mended` then compares it with the file of before on every fixed case and about 4,000 generated inputs.

## Done when

- `node autobuild/steps/tadk-checks.mjs speed 4` passes (one month and two months)
- `node autobuild/steps/tadk-checks.mjs time 15` passes: it runs the package three times and takes the median (19 s was the
  limit before; the later steps keep theirs)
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
