# TAB7S02b · Cases first: limits, guard and next move

## Outcome

The expected answers of the guard are written down as data before it is built: which acts a limit refuses, which version is given out, what happens next with a test. No command can check
these answers, so they are worked out one by one from the rules. From this step on they are frozen; S04 and S05 must satisfy them.

## Read

- autobuild/steps/TAB7-rules.md: sections 1 and 7 to 13
- packages/experiment-rules/src/contract.ts, src/constants.ts; test/cases-run.ts, test/run-cases.mjs, test/cases.test.ts (the runner of S02a)

## Owns

- below packages/experiment-rules: test/cases/{limits,guard,move}.json; in test/run-cases.mjs, cases-run.ts, cases.test.ts and reference.ts only what these three groups need
- docs/DECISIONS.md: `- TAB7S02b: …` lines (rules section 12)

## Do not change

- src/** ; the four files of cases of S02a and how their groups are compared.

## Interfaces

Each case has `name`, `why` (section and line of the rules file), `input`, `expect`. At least:

- `limits.json`, 44 acts, plus 10 for `missingCodes` and `limitsComplete`: every `op` on both sides, `per: 'currency'`, a new currency, waived and not waived, `skip` with an empty list, a limit without a value whose fact is missing under `skip` and whose currency is
  missing (both `fact_missing`), a value of the wrong type for a challenger that has the code waived (`limit_missing`) and under `skip`, an unknown act, a fact missing, of another type, not whole and named like a member of `Object`
  (`constructor`), `never` before `most`, lists in another order; a price limit with no currency in use (not complete).
- `guard.json`, 62: every line of rules section 8 in each of the three states where it can occur, both sides of each time (also `readAt` 10,000 and 10,001 ms after `now`), a time that cannot be read, the first refused and `a` allowed, both refused, the version in use with an
  empty list, a winner that is dropped. The functions are data: `drawn` (what `draw` answers) and `answers` per version; `expect` also holds how often `draw` was called and for which versions `check`.
- `move.json`, 58: every line of rules section 9, both sides of 14 and 30 days with and without `offMs`, each `applied.by`, the refusal examples with their figures, 12 refusals of 5 units, a code without a row for `a` (throws), two drops one after the other through `dropped`,
  a winner that is in `dropped` (`stay`), a return code together with a time that cannot be read (`return`), two reasons at once, a mode changed while it `waits`. A return code stands only for a touch while `watching` or an undo by staff.

The binomial figures of the refusal cases come from `simple-statistics` or direct summation in `reference.ts`; `--self` checks them. Every expected answer is worked out by reading the rules, case by case, never by running code you wrote for that.

Rule 14: the binomial tail is a known algorithm: `simple-statistics` is installed, else sum it directly; copy no file. Say in the report what was used.

## Done when

- `node packages/experiment-rules/test/run-cases.mjs --self lead verdict split forecast limits guard move` exits 0 and prints the numbers
- `node packages/experiment-rules/test/run-cases.mjs guard` exits 1 and names the missing function
- `pnpm test packages/experiment-rules` passes
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- the report lists, per file, which line of the rules has which cases, and every place where the rules file left a choice, with the choice made (also in docs/DECISIONS.md)

## Out of scope

- Any function of `src`; histories (S06b).

## For the reviewer

Work out at least fifteen cases of `guard.json`, fifteen of `move.json` and ten of `limits.json` by hand from the rules file before you look at `expect`.
