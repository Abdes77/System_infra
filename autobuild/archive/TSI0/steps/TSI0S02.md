# TSI0S02 · Cases first

## Outcome

The expected answers of the guards stand in case files, worked out by hand from the design before any function exists. The builders of S03 to S06 cannot change them. You also write the runners that hold the functions against the cases; they fail today, because the functions throw `not built`, and nobody runs them in this step's gate.

You work out every expected answer from the text of the design and the rules, never by writing the function and copying what it says. No code of a function under test may exist, also not in a scratch folder.

## Read

- docs/design/part-44.md sections 5.2, 5.4, 5.5, 5.6 and 5.8 (lines 173 to 201, 219 to 404, 419 to 433)
- autobuild/SPEC.md, "Requirements" (Q44.102 to Q44.110)
- packages/automations/src/contract.ts
- The section "Rules" of autobuild/steps/TSI0S03.md, TSI0S04.md, TSI0S05.md and TSI0S06.md: the exact order, codes and boundaries where the spec leaves a choice. Where a rule there contradicts the design or the spec beyond what `autobuild/PLAN_NOTES.md` ("Decisions of the plan") says, the design wins: write the case by the design and say it in your report under `Rule differs:`

## Owns

- packages/automations/test/cases/**
- packages/automations/src/contract.ts, members of the seven types that TSI0S01 added only, and only when a case the design asks for cannot be expressed; then say so under `Contract changed:`

## Interfaces

Every file is JSON: `{ "about": "<one line>", "cases": [ … ] }`. Every case has `id` (`choose-001`, unique), `clause` (`Q44.105 rule 2`, `5.4 table row 1`), `say` (one plain sentence: what happens and why this answer) and `in` and `out` as below. Long inputs are written as a named start plus changes: `{ "from": "<name>", "set": { "trial.full": true, "figures.0.mean": 0.2 } }`; a path is dotted, a number is an index, the value replaces what is there. `test/cases/load.ts` exports `load(file)`, which reads a file with `node:fs`, puts the starts and changes together and returns plain objects typed with `contract.ts`; a path that does not exist in the start is an error, except its last part. A number JSON cannot hold is written `{ "$number": "-Infinity" }` (also `Infinity`, `NaN`) and `load` puts the number there; an undefined member is left out.

| File | `in` | `out` | At least |
| --- | --- | --- | --- |
| `starts.json` | no cases: `definitions`, `states`, `returnFacts`, `stageFacts`, each by name | | what the others need |
| `definitions.json` | a definition | `"ok"` or `"throws"` | 36: each refusal of Q44.102 and the value just inside it |
| `contents.json` | `definition`, `content` | `"ok"` or the list `{ part, code }` | 70: each code at least twice, harmless neighbours of each, several problems at once |
| `acts.json` | `definition`, `limits`, `act` | the `ActAnswer` | 40: each `op` at, below and above; order; missing; staff with and without a value |
| `choose.json` | `definition`, `state`, `input` (a `ChooseInput`) | `{ drawOpen, number, content, why, counted }`; `content` is `"base"` or the number of the version whose content it is | 84 |
| `return.json` | `ReturnFacts` | the answer | 48 |
| `next.json` | `StageFacts` | the `NextStep` or `"throws"` | 46 |
| `numbers.json` | `fn` and `args` | the number, list, object or `"throws"` | 60: `splitLeast` (args: share and index; the fixed points below), `tenantsOnNew`, `stageMost`, `burstLeast`, `armOfTenant` (args place, stage, tenants: the runner computes `place < tenantsOnNew(stage, tenants)`; places 4 and 5 in stage 1 are `new` and `old`), `harm` (at least 6 worked out by hand with paper arithmetic shown in `say`; `lower` with `near` 1e-6), `harmOfTenants` |

What the states of `choose.json` must hold (80 is the spec's least): every condition of `drawOpen` false alone, in stage 1 to 3 and in stage 4 (also those that do **not** count there: freeze, full); one second before, at and after `watchedUntil` and `watchedUntil` + 45 minutes; arm new, old and null in each stage; each step of `choose`'s order against the next; code with another hash, with and without `returnedBases`, in and out of a trial, as `against`; wrong `format` and unreadable content for the chosen, then also for the previous; `returned` and `refused` in every place of the state; `state` null with and without a remembered one, remembered with `base`, with a trial (never its candidate); no version in use; a tenant without a place, and tenants with the places 4 and 5 in stage 1 with their arms; the candidate unreadable and then `against` unreadable, each for both arms: `counted` is false on both sides (plan P29).

`return.json` (40 is the spec's least): every cell of the table of design 5.4, one below and at each threshold; `burst.least` null; the 96 hours at the boundary; a base that a burst put in use; the order limit, failures, burst, figure with several at once; `elsewhere` together with a worse figure; `switched` with 9 active and 2, 10 and 2, 10 and 3, 60 and 3, 61 and 3, 80 and 4; more than 200 old failures; **the version in use while a trial runs in stage 1 to 3** (`stage: null`): touches of 1 and of 3 units, a burst, `switched`, `elsewhere`, and the same facts asked for the candidate, where burst and `switched` do nothing; `figures` and `tenantFigures` empty with a stage: the other causes are judged, nothing throws.

`next.json` (40 is the spec's least): every row of both tables of design 5.5; each condition missing alone; frozen; a worse figure; stale and future clock mark; 90 and 150 days; `too_few_figures` and each of its four conditions missing alone; limits not complete in stage 2 and in stage 3; `show`; `none` and `old`, each also without enough units of the stage (`stay`, `figures`); no early figure and no winner's figure (`throws`); stage 4 for cases, for tenants with and without a comparison, and with `compares: false`.

Fixed points from the spec, to be in `numbers.json`: `splitLeast` at 0, 1, 5 and 20 old failures: 0.05 gives 3, 3, 4, 7; 0.15 gives 4, 5, 7, 13; 0.5 gives 10, 13, 22, 46; 0.9 gives 66, 88, 154, 352. Check two of them by the sum of binomial terms by hand (`0.9^66 = 0.00095`, `0.9^65 = 0.00106`).

**`shape.test.ts`** (passes in this step): every file parses; ids are unique; the counts of the table; every `in` and `out` has exactly the members and kinds of values of the contract type (a small checker by hand, no unknown member, times are ISO texts in UTC, `why` and codes from the allowed lists); every value of every code list (`why`, `NextStep`, `ReturnCause`, content codes, `ActAnswer.kind`) is the answer of at least one case; `staff` of `ReturnCause` is the exception: no case of `return.json` may have it as its answer, and the shape test refuses one that does.

**Runners** (one per group, each loads its file and compares with `toEqual`; numbers with `near` by distance): `define.run.test.ts`, `content.run.test.ts`, `limits.run.test.ts` for S03; `choose.run.test.ts` for S04; `harm.run.test.ts`, `tenants.run.test.ts`, `split.run.test.ts` for S05 (their lines of `numbers.json`); `return.run.test.ts`, `stages.run.test.ts` for S06 (`burstLeast`, `stageMost` too). A runner fails when it finds no case for its functions. Each starts with `// @vitest-environment node` and imports the functions from `../../src/index.ts`. The rule that a function throws `not built` must make its runner fail, not pass (`"throws"` cases expect a `TypeError`, for `defineAutomation` any `Error` whose message does not begin with `not built`).

## Done when

- `node autobuild/steps/tsi0-checks.mjs tests cases/shape` passes
- `node autobuild/steps/tsi0-checks.mjs runners-red` passes: vitest lists all ten test files, and each of the nine runners ends with an error that says `not built`
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- the report lists, for `choose`, `return` and `next`, which case covers which clause or table cell, and `Rule differs:` with each difference or `none`

The full `pnpm verify` is not run in this step: the runners fail until S06, and nothing in S03 to S07 runs a later step's runner.

## For the reviewer

Do not run `pnpm verify`, whatever your prompt says: only the commands of "Done when". The nine runners stay red in this step; that is right.

Take 12 of the states of `choose.json`, 8 of `return.json`, 8 of `next.json`, 6 of `acts.json`, 6 of `contents.json` and 4 of `numbers.json`, chosen by you and spread over the clauses, cover `out`, and work each out again by hand from the design. Every difference is settled by the design's text; correct the case, and when a whole group is touched, work out the rest of that group too. Then look for a table cell or clause without a case. These files are frozen from here on: a wrong case is copied into the code.

## Out of scope

- Function bodies; tests other than those named; property tests (each build step writes its own).
