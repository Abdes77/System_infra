# TAB7S07 · Review of the guard

## Outcome

Somebody who did not build it has tried to break the package: the limits, the guard, the next move, the arithmetic and the proof itself. What was found is repaired, each repair with a
test, and the KPIs are read again. Steps S04, S05, S06a and S06b had no review of their own; this step is it, for them and for the whole of `src`. After it TAB2 and TAB3 build on the package.

You are the first of two readers. You find and repair, and you decide on disputed cases; after you an independent reviewer ("Review F") reads `src`, the proof and your repairs without your help.

## Read, in this order

1. autobuild/steps/TAB7-rules.md: all. docs/design/part-43.md lines 117 to 317 (sections 5.1 to 5.7)
2. packages/experiment-rules/src: all files
3. **Now write your own histories** (below), before you open anything of tools/kpi or of `test`
4. then packages/experiment-rules/test/*.test.ts, reference.ts, cases-run.ts and disputed.json (if there is one); of `test/cases/` only the names (`grep '"name"'`) and the cases you doubt; tools/kpi/experiment-rules.mjs and its
   parts; in autobuild/reports of the reports TAB7S01 to TAB7S06b and the reviews only the lines on deviations, choices, findings and wrong cases (grep)

## Owns

- packages/experiment-rules/src/**, its tests except those below, packages/experiment-rules/test/review.test.ts (new: your histories and the case of each finding)
- tools/kpi/experiment-rules.mjs, tools/kpi/experiment-rules/**, tools/kpi/test/experiment-rules.test.ts
- packages/experiment-rules/test/cases/*.json only for a case that is wrong by a line of the rules file; packages/experiment-rules/test/disputed.json, which is gone at the end
- docs/DECISIONS.md: `- TAB7S07: …` lines (rules section 12); autobuild/kpi.json and docs/KPI_LOG.md through the KPI command

## Do not change

- packages/experiment-rules/test/reference.ts, cases-run.ts, run-cases.mjs, cases.test.ts. The rows, runs, seeds and limits of the KPI command.

## Interfaces

- Your own histories: at least 20, by hand, each a list of calls with the answers you expect, aimed at what a random generator meets rarely: two things at the same moment (touch and winner, return and switch, 14 days over and a worse
  figure), exact borders of time, a drop followed by a winner, a challenger dropped for a guard goal, a currency that appears between start and first charge, a list saved while an act runs, `readAt` later than `now`,
  names such as `__proto__` as fact, code or currency, numbers at 2^53, a stage with one unit.
- Questions to answer in the report with yes or no and the line of code: can any path give a version without `check`? can an unknown, missing or malformed thing ever allow an act of a challenger? can `apply`
  come out in *staff first*, with an incomplete list, with `leadsDiffer`, from `waits`? does the sign turn everywhere for `better: 'less'`? is `c` right after a drop? would the judge of KTB6 see a fault it was not written for
  (add three faults of your own and see)? does the engine of KTB6 hide a mistake of `src` by correcting it?
- Findings: a table in the report with number, seriousness (high, medium, low), file, what goes wrong, the repair and its test. No finding of seriousness high stays open.
- Disputed cases (rules section 13): for each entry left by S04 to S06b decide by the rules file: correct the case, or reject the entry and repair the code. List each under `Wrong cases:` with file, name, line of the rules
  and reason. Delete disputed.json.
- While repairing use `node tools/kpi/experiment-rules.mjs --quick`; run the full KPIs once, at the end, in the background.
- Last: `pg_ctlcluster 16 main start` and one full `pnpm verify` in the background until its end (16 to 23 minutes). Something this track broke elsewhere (lockfile, catalog, checks, import rules, the tool's test) is repaired here. A failing
  test the track does not touch: run its file alone once and report both results.

Rule 14: nothing new is built; no search.

## Done when

- `node packages/experiment-rules/test/run-cases.mjs lead verdict split forecast limits guard move` exits 0 and test/disputed.json does not exist
- `pnpm test packages/experiment-rules tools/kpi/test/experiment-rules.test.ts` passes, with review.test.ts of at least 20 histories
- `KTB_STEP=TAB7S07 node tools/kpi/experiment-rules.mjs --only KTB5 --gate`, `… --only KTB6 --gate` and `… --plant all --gate` exit 0; `--only KTB5 --fault half-bound --gate` exits 1
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- a full `pnpm verify` exits 0 and the report has the line `Verify: exit 0 in <seconds> s, <n> tests passed, <n> failed`
- the report has the lines `Findings:`, `Questions:`, `Wrong cases:` and `Own faults:`

## Out of scope

- New behaviour, other packages, documents (S08).

## For the independent reviewer (Review F)

Read the rules file and `src` first, then write five histories of your own before you open review.test.ts or the generator. Then read the generator, the judge, the faults, the diff of this step and every changed case. Repair what you find with a
test. Then run `run-cases.mjs` with all seven groups and `pnpm test packages/experiment-rules tools/kpi/test/experiment-rules.test.ts`; not the KPIs, not typecheck, lint, check or a full verify: the gate runs the first four after you, S08 the last.
You may correct a wrong case of `test/cases/` when the rules file proves it wrong: name case, line and reason in your report.

Your report has a line that is exactly `Model: fable` or `Model: opus` (or `Model: opus (…)` with words after it): the model you run on, as your own system prompt names it. **On opus, add this section to the end of autobuild/FABLE_OWED.md**
(this brief allows that file); on fable, do not touch the file:

    ## Track TAB7: the arithmetic of tests and their guard

    | Track | Step | What Fable was to do | Commits |
    | --- | --- | --- | --- |
    | TAB7 | TAB7S07 | review of the guard of part 43 (`autobuild/COORDINATION.md` section 13, Fable points 2 and 3): all of `packages/experiment-rules/src` and the proof `tools/kpi/experiment-rules.mjs`; done on Opus at high by an agent that did not see the work | `git log --oneline --grep '^TAB7S0'` |
