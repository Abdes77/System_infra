# TAB7S06b · The proof, second part: histories and planted faults (KTB6)

## Outcome

The command of S06a also plays 100,000 random histories of tests against the rules of design 5.7 and finds 16 planted faults, so that a pass means something. TAB3 may only use the package because of this proof.

## Read

- autobuild/steps/TAB7-rules.md: sections 1, 3 and 7 to 13
- packages/experiment-rules/src/contract.ts and src/index.ts
- tools/kpi/experiment-rules.mjs, its helpers and tools/kpi/test/experiment-rules.test.ts (S06a)

## Owns

- tools/kpi/experiment-rules.mjs (its `--only KTB6` and `--plant`), tools/kpi/experiment-rules/{histories,judge,faults}.mjs; tools/kpi/test/experiment-rules.test.ts (added cases)
- packages/experiment-rules/test/histories.json and histories.test.ts (named cases); packages/experiment-rules/src only to repair what the proof finds, with a test and a line in the report; packages/experiment-rules/test/disputed.json (rules section 13)
- docs/DECISIONS.md: `- TAB7S06b: …` lines (rules section 12); autobuild/kpi.json and docs/KPI_LOG.md through the command

## Do not change

- The frozen case files (rules section 13); the rows, runs, seeds and limits of KTB5; tools/kpi/lib.mjs, validate.mjs and the other KPI commands.

## Interfaces

`--only KTB6` plays the histories, `--plant <name>|all` runs **only** the faults, whatever `--only` says, and writes neither kpi.json nor KPI_LOG.md; with `--gate` it exits 1 unless all asked for are found. `--quick` as in S06a. Seed 4307, printed.

A history is a random list of: start, draw, act with random facts, list emptied, made incomplete, a new currency, limits saved, limits read late, reads that fail, switch on and off, watcher silent, version dropped, winner, mode changed, applied, touch, worse figure, undo, time passes.
A small engine in the tool does only what `chooseVersion`, `checkFacts`, `verdictOf` and `nextMove` answer; it stands for TAB3, for the AI and for a kind that watches itself. It never corrects an answer: what `src` says is done. The stored verdict may be older than a drop, as in the real engine.

After each event an **own** judge, which calls no function of `src`, checks rules 1, 2, 4, 5, 7 and 8 of rules section 10 (rule 5: inputs are frozen and compared). Every kind of event and every `why` and `do` must have occurred (counted and printed). 0 broken in 100,000. A history that breaks a rule is made as short
as possible and kept in histories.json by name; histories.test.ts plays them all.

**16 planted faults**, each a small wrapper around the real function or the engine that makes one mistake; each must be found. The 15 of the spec: a winner applied although the leads differ; a kind applies in *staff first*; a waiting winner applied after a change of mode; a version called worse without `enough`; an
empty list stops the version in use; applied with an incomplete list; a dropped version still given; a silent watcher does not pause; a newer list revision does not pause; what was read more than 10 seconds ago still used; the check skipped for the version in use; a missing fact passes; a currency without a
value passes; a return code waits while switched off; an undo brings back something else than was in use. And one more: a version dropped after the verdict was stored is applied. `--plant all` prints `16 of 16 found` with the rule and the seed of each.

Rule 14: specific to this product; no search.

## Done when

- `node tools/kpi/experiment-rules.mjs --only KTB6 --gate` and `--plant all --gate` each exit 0 in under 60 s (state the times)
- `pnpm test packages/experiment-rules tools/kpi/test/experiment-rules.test.ts` passes; the tool's test stays under 10 s
- autobuild/kpi.json has `KTB6` with `pass` true and still `KTB5`; docs/KPI_LOG.md has the row
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- the report has the line `Wrong cases:` (or "none") and the count of each event, `why` and `do`

## Out of scope

- Histories with the database (KTB7, TAB3). This step is reviewed with S07.
