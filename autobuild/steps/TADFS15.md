# TADFS15 · Acceptance

## Outcome

The finished track is measured: the whole suite, KAD14 and K6. The report says plainly what is not confirmed.

## Read

- autobuild/steps/TADF-common.md (all of it)
- `node autobuild/steps/tadf-checks.mjs show kpis`
- `grep -h -A 6 "Not confirmed:\|Copied files:" autobuild/reports/TADFS*.md`
- K6 of main: `git fetch origin main && git show origin/main:autobuild/kpi.json | grep -A 8 '"K6"'`

## Owns

- docs/KPI_LOG.md and autobuild/kpi.json (only what `pnpm kpi:k6` writes); docs/acceptance/suites.json (only what `pnpm accept:run` writes); docs/DECISIONS.md (one line)

## Do not change

- all code, tests and tools

## Rules

Repairs nothing. Run in this order, each to its end:

1. `pnpm accept:run --only check:selftest --strict`;
2. `K6_STEP=TADFS15 pnpm kpi:k6 > .tmp/tadf-k6.log 2>&1` **once**, in the background and awaited as the full verify is
   (up to 15 minutes; it starts and stops its own server);
3. the full `pnpm verify` as the **last** command, by the common file. The gate reads its record in `.tmp/verify/`;
   any other verify command would empty it.

- A missed navigation time is reported with its reading, not BLOCKED: the machine is shared and nothing imports the
  package. A shell over 350 kB, a KAD14 under 31 or a failing test of the package is BLOCKED.
- Do not run the suite `verify` through `pnpm accept:run`: it stops at 1,000 s and records a failure of time only. One
  line `- TADFS15: ...` in `docs/DECISIONS.md` says: the full `pnpm verify` ran to its end in this step, once, by the
  builder, with its exit code and time; the gate checked its record and did not repeat it.

## Done when

- an accepted `Verify:` line, and `Whole suite:` with files, tests, failures and time of that run
- `node autobuild/steps/tadf-checks.mjs fullrun TADFS15`, `kad14`, `package`, `cases s13`, `importers` and `k6 TADFS15` pass
- the lines `KAD14:`, `K6:` (reading, target, met or missed), `Before (main):`, `Not confirmed:`, `Copied files:`, `Dependencies:` (name, version, licence) and `Deploy: nothing new runs until a feature key is on and the platform's variables are set`

## Out of scope

- Documents (TADFS16); browser suites (closing).
