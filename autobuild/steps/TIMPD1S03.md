# TIMPD1S03 · Fields

## Outcome

`fieldHash`, `decideField` and `decideRecord` answer every line of the table of design D5, and a model of 10,000 seeded
histories proves that nothing a person typed here is overwritten unless the plan or a person said so (KIMP51).

## Read

- autobuild/steps/TIMPD1-CONTRACT.md: C1, C2, C3 (`Stored` to `RecordAnswer`), C4 (`fieldHash`), C5, C6, C7 points 1 and 7
- docs/design/part-40-changes.md: D5, D6, D8, D12 ("Before the first page", "A value that was not taken"), and 4.2
- packages/server/src/intake/decide/types.ts
- packages/server/test/intake/decide/suites/fields.ts, cases/fields.ts, fixtures/random.ts
- packages/workflow/src/canonical.ts

## Owns

- packages/server/src/intake/decide/fields.ts (new)
- packages/server/test/intake/decide/fields.test.ts, history.ts (new)
- docs/DECISIONS.md: `- TIMPD1S03:` lines at the end of the section `## Final build, track TIMPD1`, only for a decision of your own

## Do not change

- types.ts and the fixtures/, cases/, suites/, fixtures.test.ts, pure.test.ts of S01 and S01b: they are the specification of this step, for the builder and
  for the reviewer (the gate compares them with the commit that closed S01b). If one
  contradicts the contract or the design, report `STATUS: BLOCKED` with the case.
- S02's files (keys.ts, candidates.ts and their tests) and everything else outside "Owns".

## Interfaces

- Provides the signatures of contract C4. TIMPD2 and TIMPD call them; TIMPD runs the model of KIMP51 again over the store.
- `decideField` follows the order of C5's table line by line, and each branch names its line (`// D5 line 6`). It never throws for
  stored values and changes nothing it was given.
- Speed: a field costs one or two hashes. On this machine `hash('sha256', text, 'hex')` of `node:crypto` (Node 22) takes about 1.0 µs
  and `createHash(…)` about 1.6 µs. Equality is `sameValue` of `@erp/settings-registry` behind `===`. Hash what the line needs and no more: 100,000 rows with 5 fields have 2 s for everything (Q40.614, S04).
- `history.ts` exports `playHistories(decide, { seed, histories, start }) → { losses, unexplained, takes, asks, decided, refilled, settled }` (`start: 'any' | 'first'`: `first` makes every
  field a first match; `settled`: fields equal after a run that differed before), with the first loss and the first unexplained field as a readable log, so that a failure
  says what happened. It takes the decider as an argument and calls no other function of `src/intake/decide/` but `fieldHash`, for the bases a
  history starts with; its verdict comes from plain values it keeps itself, by the rules of contract C6, letter by letter.
- `fields.test.ts` calls `fieldsSuite` with the real functions and adds:
  - `KIMP51 nothing lost`: 10,000 histories, `losses` 0, and the floors of C6;
  - `KIMP51 both sides equal`: `unexplained` 0 over the same histories; and in histories where nobody touches a field here and every field
    starts as created by the import, no field asks but after a required field was read empty (contract C7.7), and every field is equal at the end but for the named reasons;
  - `KIMP51 the model catches a wrong rule` (6): the real `decideField` changed in one place each: line 6 takes when nothing is said; line 9 takes when nothing is said
    (on first-match histories alone); line 7 takes; whatever would ask takes; line 6 takes after the decision `here` (each gives losses); line 5 keeps (gives unexplained fields).

## How to work

Slow commands finish sooner **without dropping any test or check**: independent parts (typecheck, lint, check, this track's tests) run at
the same time in one call, as far as 4 CPUs and 15 GB bear it; a full `pnpm verify` runs alone, in the background, with the
exact commands of contract C1 (waiting in calls under 10 minutes); a script that checks or
measures finishes in about a minute unless a reliable answer needs longer; the speed test (Q40.614) never runs beside other heavy work.
Contract C1, "Time", has the commands. Stop only processes you started.

## Done when

- `pnpm test packages/server/test/intake/decide/fields.test.ts` passes
- the plan's count of passing tests per title holds (S01's titles and the three of KIMP51, none skipped), run without a database
- the report has a line that begins `KIMP51:` with histories, losses, unexplained, takes, asks, takes by a decision,
  refilled (an emptied field without a base that the source filled again: line 8, the one exemption, said in words), and the seconds it took
- the plan's type check of the test folder passes; nothing outside "Owns" changed
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- last: a full `pnpm verify` that exited 0, run with the commands of contract C1 ("A full verify and its report line"), so that `.tmp/timpd1/verify-TIMPD1S03.json`
  and `.exit` are there and newer than every file of the track; the report has exactly one `Verify:` line, `Verify: exit 0`

## Out of scope

- Reading and writing records, links and holds (TIMPD2). Keys and rows (S02), gate and comparison (S04).
