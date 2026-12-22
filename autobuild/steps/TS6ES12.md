# TS6ES12 · Acceptance: run and record

Group 2: tracks TS6A, TS6B, TS6D and T11F are in this branch.

## Outcome

The commands that say the track is finished were run on the branch and their results are recorded. Nothing is repaired
here: a red command is reported with its output (`STATUS: BLOCKED`, its name and reading). You run each long command once;
the gate reads what they recorded. In this order, one at a time:

1. `pnpm accept:run --only
   restored-copies,copy,hosts,test:legacy,kpi:k1,kpi:k2,kpi:k4,check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`
   (`copy` is track TS6D's suite, `hosts` TS6B's: this track changed code both prove; `test:legacy`: it changed the SQL of both
   record layouts).
2. `pnpm accept:run --only test:e2e,test:a11y --strict`, then `node tools/accept/run.mjs --floor`. No browser test was added.
3. **Not worse than main**: `git show origin/main:autobuild/kpi.json` for main's readings, then `pnpm accept:run --only
   kpi:k3,kpi:k5,kpi:k6,kpi:k7`, with `node tools/kpi/k3-ready.mjs` before and after (a K3 reading without a ready record
   index is "not measured"). A KPI you could not measure gets main's entry back.
4. **docs/KPI_LOG.md**: one row `KDB8`, step `TS6ES12`: rows of other tenants in a copy (0), records copied back that differ
   (0) of how many, seconds and rows per second for 20,000 records, records per second copied back; from the `KDB8:` line of autobuild/reports/TS6ES11a.md, measured
   again when TS6ES11b changed that code.
5. The full `pnpm verify`, last.

The report has one row per KPI (K1 to K7, KDB8, browser, accessibility): target, main's reading, reading now, verdict; a
worse one is named, not explained away. K1 (`pnpm kpi:k1 --gate`) and the cases of design 5.5 (the suite `restored-copies`) are
two rows, because K1's command does not run slow files. It has a line `Deploy:`: variables a process needs to start (none is
expected), start-up checks (none), migrations (`3040` and any later one of this track). And a line `Operator:`: what the
machine that makes copies needs, none of it in the apps: `DATABASE_SECRET_KEYS`, the migrator, admin and client URLs, for Neon
`NEON_API_KEY`, `RESTORE_SOURCE=neon` and the project id (each copy is a Neon project: the free plan of docs/ACCOUNTS.md allows
few); and that CI's `db:versions --gate` needs `DATABASE_SECRET_KEYS` while a copy is alive.

## Read

- autobuild/CHAIN.md "A track is finished when"; autobuild/SPEC.md "KPIs of this track"; tools/accept/run.mjs lines 1 to 60;
  the last rows of docs/KPI_LOG.md; autobuild/reports/TS6ES11a.md

## Owns

- docs/acceptance/** and autobuild/kpi.json (written by the commands); docs/KPI_LOG.md (added lines)

## Do not change

- Any code, test, check, suite entry, timeout, limit or contract

## Done when

- `node autobuild/steps/ts6e-checks.mjs suites` prints ok: every suite of 1 and 2 recorded as `pass` after the last commit,
  every reading of 3 taken, the caps kept
- `node tools/checks/kpi-log.mjs KDB8` and `node tools/accept/run.mjs --floor` exit 0
- the report has the KPI table, the lines `Deploy:` and `Operator:` and the line `Verify: exit 0`

## Out of scope

- Repairs of any kind; the documents (TS6ES13).

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database or service:
  `unset NEON_API_KEY` in every command you run.
- After your last change, one full `pnpm verify` to its end, in the background with a timeout of 3,600 s, and wait
  for it (12 to 23 minutes). It contains typecheck, lint, check and all ordinary tests: after it passed, run none of
  them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and below it
  `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If tests fail
  that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red twice is
  `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was checked. One
  who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit 0` alone on its
  line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- Ids and counts only in rows, reports, logs, errors and answers: never a value of a record, a URL, a password or a key.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
- No new screen and no new browser test (owner, 9 December 2026).
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track TS6E`. Shared
  documents get added lines only.
- Names of other tracks were compared with the merged code before this group began. Where one still differs, the code
  wins; say so under `Deviations:`.
