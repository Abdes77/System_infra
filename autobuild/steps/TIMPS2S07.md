# TIMPS2S07 · Acceptance and documents

## Outcome

The finished track is proven by the acceptance run and its measures, and whoever comes next finds in the documents what the undo does, how to build on it, and what is still owed.

## Read

- autobuild/SPEC.md; every report and review of the track in autobuild/reports/; `git diff --stat origin/main...HEAD`
- packages/server/src/intake/{undo.ts,mark.ts,notice.ts}, packages/server/src/jobs/intake-undo.ts, packages/api-contract/src/contract/intake/undo.ts: every sentence you write is checked against them
- docs/ARCHITECTURE.md, the section of track TIMPS1 (`grep -n "Intake core" docs/ARCHITECTURE.md`); docs/BUILD_REPORT.md, its last section; docs/HOWTO.md "Ask whether an import made a record" and "Do bulk work in slices"; docs/DECISIONS.md, its last lines
- docs/HOWTO.md "Keep pnpm verify under its limit"; tools/test/count.mjs lines 1 to 25

## Owns

- docs/ARCHITECTURE.md, docs/BUILD_REPORT.md, docs/HOWTO.md, docs/DECISIONS.md, docs/KPI_LOG.md: added sections and lines only. tools/test/count-baseline.json is written by the gate (`baseline`), not by you

## Do not change

- `packages/intake/**`, `packages/intake-files/**`, `packages/server/src/intake/{sources,documents}/**`, `packages/jobs/**`: other tracks'. No file
  `load.ts` or `preview.ts` in `packages/server/src/intake/`: track TIMPS, built at the same time.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED), `apps/**`, `docs/design/**`, `autobuild/UI_DEFERRED.md`.
- All code. A failure is reported (`STATUS: BLOCKED` with the command and the failing tests), not repaired. `autobuild/kpi.json` and `docs/acceptance/**` are written by their commands only.
- autobuild/UI_DEFERRED.md gets **no** row, against the spec's outline (rule of 23 December 2026: owed screens are named to the chain session).

## Interfaces

**Documents** (plain English):

- ARCHITECTURE, a section `## Undo of an import (track TIMPS2)`: the start and its refusals, the phases of the job, the two kinds of rows, what "changed since" means (present version, link, later saves less what was taken back), the reasons a record is kept, whose rights, the marks and notices, what a restore does, the index 4007. Compare the row `intake.undo` of section 10 with the contract.
- HOWTO, `## Undo a bulk write`: what a bulk job must leave behind so that it can be taken back (a ledger with command ids before the write, the version each write made, its settling), and the rules this track learned: never send the old version, never send an old command id in a new run, ask `isPointedAt` before a delete, read the version before the history, one record once a page.
- DECISIONS, `- TIMPS2S07: …`: what the steps settled and nobody wrote down yet, each on one line.
- BUILD_REPORT, `## Final build, track TIMPS2` as the last section: each step, the KPIs, the findings of S06 and their repairs, what is not verified.
- KPI_LOG: a row for KIMP6. K1, K2 and K6 are written by their commands.
- FABLE_OWED.md is not yours: if its line for S06 names a path that will move at closing, say so in the report.

**Readings.** `Before:` for K6 the row `TIMPS2START` of docs/KPI_LOG.md (103.7 ms, shell 344.84 kB, taken alone on this machine before the first step); for K1 and K2 `git show $(git merge-base origin/main HEAD):autobuild/kpi.json`. Run K6 (`K6_STEP=TIMPS2S07 pnpm kpi:k6 --gate`) and KIMP6 yourself; K1 and K2 are S06's readings.
K6 must be at target. Two readings of the same code can lie 15 ms apart, so write both numbers beside each other, a worse one as worse, and take no further readings. This track changes nothing in the client: a grown shell needs an explanation (main's, after a merge).

**The whole verify and the count baseline.** The uncapped whole run stands in place of the suite `verify` of `pnpm accept:run`, which is stopped at 1,000 s while a whole run takes longer here with every test passing (as TIMPU1S13, TIMPVAS01 and TIMPVJS09 did). `accept:run` runs the short suites. No limit is raised and nothing is left out.
- You start the run as every step does. When the files are still those of S06's run it does nothing; after a merge of main it runs. The gate judges it, and when only documents changed since, it runs the tests that read them.
- The gate then compares the run with tools/test/count-baseline.json (no test lost) and writes the file anew, because this track's new test files belong in it.
- DECISIONS gets the line `- TIMPS2S07: the suite "verify" of "pnpm accept:run" is not used: …` with the seconds of the run.

**The report** holds, for the orchestrating session's "ready" message:

- `KPIs:` KIMP6, K1, K2, K6, each with its target; `Before:`; `Not verified:`
- `Deploy:` the one migration, `4007_intake_writes_record` (an index built concurrently, additive, no online step), no variable, no start-up check, nothing visible while `intake.core` is off
- `Deleted files:` the reading of `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive' ':!autobuild/specs/TIMPS2'`: it must print nothing
- `Screens owed:` the undo screen (design section 7, the line marked [TIMPS2]: before, what will go; afterwards what was kept and why, each opening its record), with `intake.undo.start`, `intake.undo.kept`, `intake.runs.get`, and the `link` of both notices, which waits for a screen
- `For the chain session:` every such line of the steps; that TIMPS runs KIMP6 once more over a real load (Q40.143), finds both notice kinds and `noticeEnd` here, and has migration 4008; the shared lists of whoever merges second

## Done when

- `node autobuild/steps/timps2-gate.mjs deleted`, `fences`, `mounted`, `owed` exit 0
- `node tools/verify.mjs --only check` exits 0 (the document checks are in it), then `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` (a shallow clone first needs `git fetch --unshallow origin`)
- `pnpm test packages/server/test/intake/undo.test.ts` passes, then `K6_STEP=TIMPS2S07 pnpm kpi:k6 --gate` exits 0
- The documents have the named sections; the report has the named lines

## Out of scope

- `pnpm test:e2e`, the archive step, the pull request and the message to the chain session: the orchestrating session. Any repair.

## Your checks and your full run

- Order 1263: the command `run` below decides by itself what runs. For S04, S05b and S06 that is typecheck, lint, check and all tests of the packages changed since the last whole green run and of those that use them; for S05 and S07 the whole verify. Start it the same way in every step.
- Order 1256: when a permission check refuses a command, do not make the same change with another tool. Stop, and report what was refused. Edit source files with the edit tool from the start.
- `pg_ctlcluster 16 main start` first. `node autobuild/steps/timps2-gate.mjs beside <test files>` runs `pnpm test` of them **beside** one lane of typecheck, lint and check, as `pnpm verify` does. That is the only thing that runs side by side: never two
  vitest processes, and never anything beside `red`, `green`, `kpi:*` or a whole verify (4 CPUs, 15 GB, one test database). Leave out no test or check to save time. Here run every command alone: K6 builds and measures the client.
- When all of "Done when" holds, start the whole verify detached as your **last command**:
  `mkdir -p .tmp/timps2; setsid nohup node autobuild/steps/timps2-gate.mjs run TIMPS2S07 > .tmp/timps2/start-TIMPS2S07.log 2>&1 &`
  Then write autobuild/reports/TIMPS2S07.md (first line `STATUS: DONE`) and end. **Do not wait for the run and do not write a `Verify:` line**: the gate waits for the run, judges it and writes the line. After the start change no file but your report: the run is judged
  by a hash of all files taken before and after it. A tree that already passed is not run again, so start it in every case.
- A red run is a red step. Before a test is called chance, its log and the database's (`/var/log/postgresql/`) are read; then the run may be started again on the same files, and the report says why.

## Note for the reviewer

You did not see the work being built. Hold every sentence of the new sections against the code and every number against its reading, and correct the documents. Never wait for a whole `pnpm verify`; as your last command, before you write your report, start the `run` of the section above:
documents do not count for it, so it does nothing unless other files changed.
