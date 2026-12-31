# TIMPVHS08 · Acceptance: the suites, K1, K2 and K6, one full verify

## Outcome

The finished track is measured, and each reading is written down as it was. You change no code, no test, no limit and no check; a failure that needs code is
`STATUS: BLOCKED` with the evidence.

## Read

- autobuild/SPEC.md (KPIs, Q40.228); autobuild/reports/TIMPVHS07.md, TIMPVHS07b.md; the last lines of autobuild/reviews/TIMPVH-fable-review.md
- tools/accept/suites.json, entries `verify`, `kpi:k1`, `kpi:k2`; the last rows of docs/KPI_LOG.md

## Owns

- written by the commands: docs/acceptance/suites.json, docs/KPI_LOG.md, autobuild/kpi.json
- docs/DECISIONS.md: `- TIMPVHS08: ...` (at the end of the TIMPVH section, not of the file); autobuild/reports/TIMPVHS08.md

## Do not change

Everything under `packages`, `apps`, `tools`, `e2e`, the review file and all other documents. **First check:** the review file ends with `Final commit: <hash>` and
`Verdict: approved`, and the track's code has not changed since that commit. If not, `STATUS: BLOCKED`; never write these lines yourself.

## Interfaces

Run each once, one at a time, nothing beside it, the long ones in the background:

1. `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`. In a shallow clone first `git fetch --unshallow origin`.
2. `pnpm accept:run --only kpi:k1,kpi:k2 --strict`. **Known:** on this container with 4 processors either suite can miss its time limit (240 s and 100 s). Such a
   suite, and only one stopped by its time, is run once more directly to its end (`pnpm kpi:k1 --gate` or `pnpm kpi:k2 --gate`). Both readings go in the report, in the words
   "missed on time, complete run passed". A leak or a matrix below 100 % is a failure, whatever the time.
3. `pnpm kpi:k6 --gate`. If only the navigation time misses its limit, once more alone, both readings in the report; a second miss is `STATUS: BLOCKED`. Compare with
   `git show $(git merge-base origin/main HEAD):autobuild/kpi.json` and name the difference: no file of a client package or app changed in this track.
4. `pnpm test packages/server/test/connectors`: cases H19 and O10 give the reading "hosts outside the constants"; add the numbers of TIMPVHS07.
5. One full `pnpm verify`, as below. **The suite `verify` of `accept:run` is not used**: it stops at 1,000 s and a complete run needs more here. This departs from the
   spec, as TIMPV1S09a and TIMPCOS06 did; write it as a decision line. The full verify runs again at the track's closing, after `main` is merged.

The report has these lines, each from the start of a line: `Suite verify:`, `Suite kpi:k1:`, `Suite kpi:k2:` (result, seconds, the second reading if there was one), `K1:`,
`K2:`, `K6:` (value, and against main), `Hosts outside the constants: 0` (then over how many settings and cases), `Migrations: none`, `Frozen: none`, `Deploy: nothing`,
`Deleted files:`, `Not verified:` (no real vendor was called; no connector uses the new members yet).

## Gate note

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.

- **One full `pnpm verify`, last and alone**, in the background (`pg_ctlcluster 16 main start` first). It takes up to 32 minutes; wait for
  its end. Then `cp .tmp/verify/vitest.json .tmp/timpvh-verify-TIMPVHS08.json`, and only after exit 0 the line `Verify: exit 0` (exactly, alone) in
  `autobuild/reports/TIMPVHS08.md`, seconds and test counts on the next line. A run that began before the last commit of code does not count.
- If a test outside this track fails, run its file alone; if it passes, run the full verify once more and name both runs. If it fails again:
  `STATUS: BLOCKED` with the evidence. Never change or skip it.
- **Reviewer:** compare the report with the recorded readings and logs; run nothing again, the gate does.
- New test files hold no `.skip`, `.only`, `.todo`, `.fails`. No existing test file changes. Leave no process running that you started.

## Done when

- check:selftest, frozen:reviewed and e2e-gate:reviewed are `pass` in docs/acceptance/suites.json
- `pnpm kpi:k1 --gate` gives 0 leaks and `pnpm kpi:k2 --gate` 100 %, each run to its end
- `pnpm kpi:k6 --gate` exits 0, at most at its second run, and the difference to main is named
- the connector tests pass, with 0 hosts outside the constants
- the report has all its lines; a miss on time is called a miss on time
- a `- TIMPVHS08:` line on the suite `verify`
- the three phases and one full verify, `Verify: exit 0`

## Out of scope

Documents (S09), browser suites, the merge of `main`, the pull request.
