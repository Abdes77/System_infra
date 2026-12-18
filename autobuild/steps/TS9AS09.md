# TS9AS09 · Documents of track TS9A (added lines only)

## Outcome

Someone who never saw the track can run, check and extend the reporting copy from the documents,
and the owner knows the one thing left to do on the hosted database (`autobuild/SPEC.md` Q32.9;
design part 32, sections 2.13 to 2.15, 8, 10). Every name, command and line format is taken from
the code and the reports as they are, not from the design where they differ. Only added lines in
every shared document (CHAIN.md rule 4); nothing other tracks wrote is rewritten.

1. `docs/ARCHITECTURE.md`: a section `## Reporting copy (track TS9A)`: `getTenantDb(tenantId, role?,
   { copy: 'reporting' })`, `tenantDbFor`, `TenantDbOptions`, `tx.source`, `tx.asOf`; where a read
   runs (role `client` only; `reportingState`, its cache, the lag rule, the four variables and their
   defaults); the one prologue; the fallback, the `reporting.fallback` line and the recovery-conflict
   retry; the read-only refusal; what reads the copy (`records.exportCsv` and its `asOf`) and what
   never does (interactive reads, writes, the import); the test seams (`reportingStandInEnv`,
   `setReportingProbeForTests`, the extended `poolProbe`), `pnpm test:replica` and `pnpm perf:csv`.
   Add the four variables as added lines to section 18.
2. `docs/RUNBOOK.md`: a section `## Reporting copy`: what reads it; the variables; how to check it
   (`pnpm db:reporting status` and its line format); what `usable=no` with `lag` or `error` means
   and that exports then read the database itself; how to switch it off (unset the variable); the
   `reporting.fallback` log line.
3. `docs/HOWTO.md`: a section `## Make a heavy read use the reporting copy`: when (a large export
   or report, never an interactive read or a read before a write); how (the option, a second store
   with the request's deps, `asOf` from the first transaction, as `records.exportCsv` does); how to
   test it (`reportingStandInEnv`, the probe, the K1 cases in `packages/server/test/isolation`).
4. `docs/HUMAN_TODO.md`: the TS9A lines of design section 8, word for word with the commands as
   they are now: section 2 (accounts) "A read replica for reports", section 5 (variables), section 9
   (live checks, the export of 50,000 rows on the hosted database). The Neon page named in design
   section 8 cannot be reached from this machine (only the npm registry and GitHub are), so keep the
   line as written. Do not add the `pnpm test:replica` line again if TS9AS04 added it; add it to
   section 9 if TS9AS08 recorded KR1 as not run.
5. `docs/BUILD_REPORT.md`: a section `## Final build, track TS9A` in the form of the TSET section:
   per requirement Q32.1 to Q32.9 its verdict and proof; KR1, KR2, K1 to K7 and the browser suite
   with the readings of `autobuild/reports/TS9AS08.md` (KR1 "not run" when the sandbox refused the
   standby, never "pass"); the frozen clause changed (tenancy.md §4.1,
   with its record line and review); the reviews owed to Fable (each `TS9A` row of
   `autobuild/FABLE_OWED.md`, at least TS9AS01); the UI_DEFERRED line of TS9AS03; the "reuse
   existing ... instead of port" lines of `docs/DECISIONS.md`. `node tools/checks/report.mjs`
   wants a row starting with each suite id of `docs/acceptance/suites.json` and its result: add the
   row of `test:replica` (an added line in the suites table where the other suite rows are) and
   correct nothing else there.

Reuse before port (owner, 15-17 December 2026): this step writes no code; if it ever needs a
helper, it uses what main has, and a duplicate of existing code is a MUST finding for the reviewer.

6. `autobuild/FABLE_OWED.md`: in every `| TS9A |` row that still says `commits: filled at review`,
   put the commits of that step (`git log --oneline --grep '^TS9AS0<n>'`, short hashes, the build and
   its review); for the whole-track row of TS9AS07 the commits of TS9AS07. This brief names that file
   as the one file under `autobuild/` besides your report that you change (rows' last cell only).

## Review

Opus at high: each new section against the code and the reports (names, commands, line formats,
defaults), added lines only, the FABLE_OWED commits.

## Read

- `autobuild/SPEC.md`; `docs/design/part-32.md` 2.13 to 2.15 and section 8
- `autobuild/reports/TS9AS01.md` to `TS9AS08.md` (Deviations, readings), `autobuild/FABLE_OWED.md`
- `packages/db/src/reporting.ts`, `packages/db/src/tenant-db.ts` (the option), `tools/db/reporting.mjs`
  (usage lines), `.env.example` (the four lines)
- The TSET section of `docs/BUILD_REPORT.md`; the headings of `docs/RUNBOOK.md`, `docs/HOWTO.md`,
  `docs/HUMAN_TODO.md` sections 2, 5 and 9; `docs/ARCHITECTURE.md` section 18

## Owns

- `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md`, `docs/HOWTO.md`, `docs/HUMAN_TODO.md`,
  `docs/BUILD_REPORT.md`: added lines only; `docs/DECISIONS.md` (lines at its end)
- `autobuild/FABLE_OWED.md`: the last cell of the `| TS9A |` rows (item 6)

## Do not change

Any code, test, check, tool or configuration; `docs/KPI_LOG.md`, `docs/acceptance`,
`autobuild/kpi.json` (TS9AS08's readings); `docs/contracts`, `docs/plan`, `docs/design`,
`docs/REQUIREMENTS.md`, `CLAUDE.md`, `docs/README.md`.

## Done when

- `pnpm verify` exits 0 within 1000 s (`pnpm check` reads the runbook and the report).
- `git diff --numstat HEAD -- docs` shows no removed line.
- No `| TS9A |` row of `autobuild/FABLE_OWED.md` still says `filled at review`.
- The five sections or lines above exist with the names the plan's checks look for.
- `node tools/checks/findings.mjs --report` exits 0; `node tools/checks/report.mjs` names nothing of
  this track (today it already fails on main for `views-resolve`, a row of track T09B: do not repair
  it, CHAIN.md rule 7; write it under `For the chain session:` in your report).

## Out of scope

Code and tests; KPI readings (TS9AS08).
