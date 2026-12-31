# TAB7S08 · Acceptance and documents

## Outcome

The track is measured once more as it stands, the readings are written down, the documents say what is now built, and one full `pnpm verify` has passed on the final tree. No code changes here: a failure is reported as it is.

## Read

- autobuild/steps/TAB7-rules.md: all (you describe it)
- packages/experiment-rules/src/index.ts, contract.ts and the first comment of each other file of `src`; the first comment of tools/kpi/experiment-rules.mjs
- autobuild/reports: TAB7S01 to TAB7S07 with their reviews, only the parts on deviations, findings, choices, `For TSI3:` and copied files
- docs/ARCHITECTURE.md lines 38 to 60, 134 to 140 and 1641 to 1715 (the form of a pure package's section); docs/KPI_LOG.md lines 1 to 10

## Owns

- docs/ARCHITECTURE.md: one row for `packages/experiment-rules` in the table of section 1, one line `experiment-rules -> ads-signals` in the list and one point below it in section 2, one new
  section `## Tests of everything: the arithmetic (track TAB7)` at the end of the file; and in the point on `packages/ads-signals` of section 2 the words "no package may import it yet, only", which are no longer true:
  "only `packages/experiment-rules` (track TAB7)," with the rest of the sentence kept
- docs/DECISIONS.md: `- TAB7S08: …` lines under `## Final build, track TAB7`
- autobuild/kpi.json and docs/KPI_LOG.md through the KPI command

## Do not change

- Code, tests, tools, configuration, `docs/design`, `docs/plan`, `docs/REQUIREMENTS.md`, `docs/BUILD_REPORT.md`; anything another track wrote in a shared document (`autobuild/CHAIN.md`, rule 4: own section or
  lines only; the one changed sentence named above is false because of this track). When a command fails: `STATUS: BLOCKED` with the command and the end of its output.

## Interfaces

Do it in this order, so that the full verify sees the final tree:

1. In the background, once: `KTB_STEP=TAB7S08 node tools/kpi/experiment-rules.mjs --only KTB5 --gate`, then `… --only KTB6 --gate`, then `… --plant all --gate`. While they run, write the documents. (Code and tools are what S07's gate measured; this is the reading of
   the finished track.) No frozen contract file changes in this track; `node tools/checks/frozen.mjs --reviewed` needs the whole git history and this clone is shallow: it is the track session's at closing.
2. The section in docs/ARCHITECTURE.md, 60 to 120 lines: what the package answers and what it never does; the files of `src`; the functions with question, inputs and the rule that decides; the order of the guard; the order of
   the next move; the constants and why they are no settings; the limit of the method (a version with more payers whose largest companies pay less can be named a winner; the figures of the KPI row; staff decide when the two leads
   differ); how the tests, the frozen cases and the KPI command prove it; how to add a case or a planted fault. Present facts only, no plans.
3. docs/DECISIONS.md: one line for each settlement [S1] to [S30] of the rules file and the brief of S01 ("what was open, what was chosen, why"), except those that `grep -n '^- TAB7S' docs/DECISIONS.md` shows already (append with `cat >>`, never open the file), and one line each for: the KPI limits of the row "largest tenth pays 40 % less"
   are the design's values plus 2 points, read with 12,000 runs; steps S01 to S06b ran no full verify (spec); at 80/20 with three guard goals of which more is better the 3.75 % of design 5.6 does not hold (the figure); the cases a reviewer corrected, if any; whether Review F ran on Fable or Opus.
4. Last, when 1 to 3 are done and the KPI commands have ended: `pg_ctlcluster 16 main start`, then the full `pnpm verify` in the background until its end (16 to 23 minutes; it may run longer than the 1,000 s of the gate, which is why the gate reads your line and
   the result file `.tmp/verify/vitest.json` and does not run it again, `autobuild/CHAIN_C.md` difference 8). **After it run no `verify.mjs` of any kind** (each run empties that folder) and change nothing but your report. A failing test outside this package: run its file alone
   once, report both results, do not touch it.

Lines of the report: `Verify: exit 0 in <seconds> s, <n> tests passed, <n> failed`; `KTB5:`, `KTB6:` with reading and target; `Copied files:` (none, or their rows in THIRD_PARTY.md); `Deploy: nothing` (no variable, migration, job or
start-up check; no app imports the package: show `git grep -n '@erp/experiment-rules' -- apps packages ':!packages/experiment-rules'` is empty); `For the chain session:` with these points: 

- TAB2: passes the required `watching` to `verdictOf`; while it is true `challengers` is only the winner, `stages`, `uncut`, `guards[].stages` and `drawnCounts` hold only stages begun since the winner came into use, and `days` counts from then; otherwise
  `challengers` leaves out dropped versions and `stages` is all of the test. It makes a new verdict also after a drop, not only when totals changed. It gives `forecast` its `hitShare`, `challengers`, and `share` and `unitsPerDay` of the two versions compared.
- TAB3: passes `dropped`, `off`, `offMs`, `applied` and `refusals` to `nextMove`, with a row for `a` for every code, also when `a` was never refused; sets `returnCode` only for a touch while `watching` or an undo by staff; stores waived codes with their currency
  (`price_floor:EUR`); gives every act of a kind at least one limit, because an act no limit names is refused, for the version in use too; ships a new code together with its fact, because a missing fact refuses the version in use too; settles what a `never` touch does while a
  test `waits` (its Q43.306 names only `running` and `watching`).
- The figure of the guard row without a limit (S06a), and the time of KTB5 if it was over 300 s.
- the line for TSI3; the open line in autobuild/FABLE_OWED.md; `git fetch --unshallow` before `frozen.mjs --reviewed` at closing.

Rule 14: nothing is built; no search.

## Done when

- autobuild/kpi.json and docs/KPI_LOG.md have the readings of this step for `KTB5` and `KTB6`; `--plant all --gate` exited 0
- docs/ARCHITECTURE.md has the section, the row, the two lines and the corrected sentence; `git diff --stat` shows only added lines in the shared documents, and that one changed place
- docs/DECISIONS.md has a line for every settlement
- a full `pnpm verify` exits 0 on the final tree, `.tmp/verify/vitest.json` is its result, and the report has its line and the others above

## Out of scope

- Repairs, merging `main`, `pnpm test:e2e`, the pull request (the track session at closing).
