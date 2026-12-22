# TADNS09 · Licences and acceptance

## Outcome

The whole track is measured once more as it stands: all tests of the repository, the licences, the
self-test of the checks, and the track's own measures. The readings are written down. Nothing is
repaired here: a failure is reported as it is.

The full `pnpm verify` of the acceptance is your own run, with its proof; the gate checks the proof and
runs typecheck, lint, check and the package's tests again. It leaves out the `verify` suite of `pnpm
accept:run`: that suite stops at 1,000 s, and `pnpm verify` takes 1,150 to 1,370 s here with every test
passing (`autobuild/CHAIN_C.md` differences 5 and 8). No limit is raised.

## Read

- autobuild/SPEC.md: "KPIs of this track", Q41.211
- autobuild/steps/TADN-contract.md: section 6
- autobuild/reports/TADNS06.md (`Splits:`), TADNS07.md (`Differences:`, `Branches:`), TADNS08.md
  (`Finds:`), and in every report and `.review.md` of the track the lines on deviations and `Rule 14:`
- docs/KPI_LOG.md lines 1 to 10 (the row format)

## Owns

- docs/KPI_LOG.md: one added row; docs/DECISIONS.md: `- TADNS09:` lines in the track's section
- the gate itself writes docs/acceptance/suites.json, autobuild/kpi.json and the K6 row of docs/KPI_LOG.md

## Do not change

- Code, tests, tools, configuration and every other document. When a command fails, write
  `STATUS: BLOCKED` with the command and the end of its output.
- Do not run `pnpm accept:run`, `pnpm kpi:k6` or `pnpm test:e2e`: the gate runs the first two after you, the
  track session the third at closing.

## Interfaces

1. `node autobuild/steps/tadn-checks.mjs` with `package`, `round6`, `cases`, `golden`, `tables` (nine functions) and
   `tests`, as they stand among the checks of this step in autobuild/plan.json; `pnpm check:licences`.
2. The row `| <today> | TADNS09 | KAD6 | signals part: 0 of 10000 cases differ in 5 ways of repeating and 4 runs of
   the golden file (seed 4106); <n> of <n> fixed cases; 0 disagreements with the reference; 0 of 10000 splits
   break a promise | target met |` as one unwrapped line at the end of the table of docs/KPI_LOG.md, with the numbers you read (or
   `target missed; <what>`). One row only, also after a retry. KAD6 as a whole is TADP's, so nothing goes into
   `autobuild/kpi.json` for it.
3. K6 at the start of the track: the entry `K6` of `git show 88093ffb:autobuild/kpi.json`.
4. `git grep -n '@erp/ads-signals' -- apps packages ':!packages/ads-signals'` finds nothing.
   `git diff --name-status --diff-filter=D 88093ffb...HEAD -- . ':!autobuild/archive'` prints nothing.
5. One unwrapped line `- TADNS09: …` in docs/DECISIONS.md: the acceptance's full verify is the builder's run
   with its proof, in place of the `verify` suite, with the words "autobuild/CHAIN_C.md differences 5 and 8".
6. Last: the full `pnpm verify`.

Lines of the report, each with its content: `KAD6:`, `K6 before:`, `Copied files:` ("THIRD_PARTY.md: no copied
file", after reading the step reports), `Importers:` (none), `Deleted files:` (none), `Deploy: nothing` (no
variable, start-up check, migration or job; no app imports the package), `For the chain session:` (what the
step reports leave to others, or "none").

## Done when

- `pnpm check:licences` and the commands of item 1 exit 0
- docs/KPI_LOG.md has exactly one KAD6 row of this step
- the two `git` readings of item 4 are empty
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- the report has the seven lines above
- last: a full `pnpm verify` exits 0, with its proof, as contract section 6 says

## Out of scope

- Repairs; the documents (S10); merging main (only after S10), `pnpm test:e2e` and the message to the chain session (the
  track session).
