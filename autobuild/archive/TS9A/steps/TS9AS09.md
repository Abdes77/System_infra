# TS9AS09 · Documents of track TS9A (added lines only)

## Changed after the merge of main (23 December 2026); this section wins over the text below

Main 4a3dfb7e is merged and reviewed. Read `autobuild/reports/TS9A-MERGE.md` and
`autobuild/reports/TS9AMERGE.review.md`; describe the code as it is after them. Also say:

- ARCHITECTURE (and HOWTO where a builder needs it): what proves that a URL is a copy (role-safety
  check, same user and database name, same cluster identifier or none readable on both sides, and a
  server that is not in recovery counts only when it is the database itself: same
  `pg_postmaster_start_time()`; so a promoted standby, a branch or a clone is refused); the place in
  the tenant's cap on database work, held over the one rerun; that `fn` of a reporting read can run
  twice and must only read; `TenantDb.copy` and that a wrapper keeps it (`{ ...db }`); that a store on a
  reporting handle uses neither the kept readiness of computed fields nor the totals memory; that an
  export the copy refuses as "still being prepared" is read again from the database itself; that the
  audit is written with the request's own handle.
- ARCHITECTURE and RUNBOOK: `pnpm dev:stack` (`dev`, `e2e`) sets `REPORTING_TENANT_DATABASE_URL` to the
  client role's own tenant URL with `application_name=erp_reporting`; `pnpm db:reporting status` in a
  plain shell still prints `no reporting copy is configured`.
- RUNBOOK and HUMAN_TODO: on the first hosted run, check that `erp_client` can run
  `pg_control_system()` on both sides; when neither can, the proof is the weaker one. New HUMAN_TODO
  ids carry `TS9A`. After a standby was promoted, the variable must be changed.
- BUILD_REPORT: both frozen files (`docs/contracts/tenancy.md` §4.1 and §9;
  `packages/server/test/contract/preview-rights.test.ts`, the helper only), the merge, its review on
  Fable and what it corrected; Q32.6 with the proof "`e2e/extras/csv.spec.ts` through the stand-in
  (TS9AS07, median 88.0 s without, 89.3 s with)"; the time limits as `TS9AS08a.md` has them.
- Item 6 (`autobuild/FABLE_OWED.md`): fill the commits of the `| TS9A |` rows, and in the same cell say
  for TS9AS01, S02, S03, S05 and S07 "done on Fable at high after the merge, 23 December 2026:
  autobuild/archive/TS9A/reports/TS9AMERGE.review.md", and for the plan review "final on Opus (order
  14)". TS9AS03 is built as TS9AS03a: its commits are those of both.
- `pnpm verify`: run it to its end; its time is known to be over 1,000 s. The report has the line
  `Verify: exit 0` with seconds and counts. "Within 1000 s" below no longer applies to this step.
  It is your last start of `tools/verify.mjs`: every start of it, `--only` too, empties
  `.tmp/verify/`, whose `vitest.json` the plan's first check reads. For single phases use `pnpm lint`
  and `pnpm check`. The reviewer does the same.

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
   with the request's deps, the earliest `asOf` of its transactions, as `records.exportCsv` does, which keeps the earliest over all its transactions); how to
   test it (`reportingStandInEnv`, the probe, the K1 cases in `packages/server/test/isolation`).
4. `docs/HUMAN_TODO.md`: the TS9A lines of design section 8, word for word with the commands as
   they are now: section 2 (accounts) "A read replica for reports", section 5 (variables), section 9
   (live checks, the export of 50,000 rows on the hosted database). The Neon page named in design
   section 8 cannot be reached from this machine (only the npm registry and GitHub are), so keep the
   line as written. Do not add the `pnpm test:replica` line again if TS9AS04 added it; add it to
   section 9 if TS9AS08 recorded KR1 as not run.
5. `docs/BUILD_REPORT.md`: a section `## Final build, track TS9A` in the form of the TSET section:
   per requirement Q32.1 to Q32.9 its verdict and proof; KR1, KR2, K1 to K7 and the browser suite
   with the readings of `autobuild/reports/TS9AS08a.md` (KR1 "not run" when the sandbox refused the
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
