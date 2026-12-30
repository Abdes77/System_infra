# TIMPVGS10 · Acceptance: the live test file, the readings and the acceptance commands

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate runs the commands of "Commands"
below but the full verify, and the three phases. Run those as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.
The repository's typecheck leaves test files out, so check yours with a command of its own, as the gate does (add every other test file you change):
`mkdir -p .tmp && printf '%s' '{"extends":"../tsconfig.base.json","compilerOptions":{"types":["node"]},"files":["../packages/server/test/live/intake-google.live.test.ts"]}' > .tmp/google-ts-TIMPVGS10.json && pnpm exec tsc --noEmit -p .tmp/google-ts-TIMPVGS10.json`

When all of that passes, run the full `pnpm verify` **once, last, in the background, to its end**, with nothing beside it: 20 to
40 minutes here, so never stop it for its time. Then `cp .tmp/verify/vitest.json .tmp/google-verify-TIMPVGS10.json` and
write `Verify: exit 0 in <s> s` at the start of a line of your report, only if that was its exit code. The gate reads the copy: the
whole suite, none failed, `google-harden.test.ts` in it, and that the run began after the last commit of TIMPVGS10c. **The files exist.** The first attempt wrote the live test, the lines of `.env.example`, the rows and its report (`git show 7348dc482:autobuild/reports/TIMPVGS10.md`); its full run was red in three timing tests outside the track. TIMPVGS10a, 10b and 10c came after it, so read the live test again as a critic,
run every command again, and bring your own rows of docs/KPI_LOG.md up to date. This run covers TIMPVGS10a, 10b and 10c too. Right before it, with nothing else running: `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, then `vacuum analyze` on erp_test, then `pg_ctlcluster 16 main restart`. Then write `uptime`, `free -m`, `df -h /`, the number of databases and the tenants in erp_test into your report.
If packages/server/test/inbox/ai/kpi.test.ts is red, write which LINE failed and the count of outcomes: line 166 (fewer than 10) is a missing answer, not a slow machine; keep that run's whole log and name its path.
If it is red only in files outside the track, run those files alone up to three times, write all of it down, end with STATUS: BLOCKED and start no second full run. Raise no
limit and change no other test for it. Stop what you started.

**Reviewer.** Read the live test (no token, cell or name printed; no request without its variables), the lines of `.env.example` and the rows of the log. Rerun no
suite, no K6 and no full verify: the gate repeats the short commands. Only a change to the live test asks for `pnpm test:live intake-google` and the phases.

The full verify is not in the gate, and the suite `verify` of `pnpm accept:run` is not used: it stops at 1,000 s, no limit is raised (docs/DECISIONS.md), and the full
run is repeated when the track closes. Never start `pnpm accept:run` without `--only`: it then runs every suite for hours, whatever other flag is given (`--help` too).

## Outcome

The finished track is measured once more, every acceptance command passes, and the live test exists and is skipped.

## Needs of TIMPV1

Nothing. `pnpm test packages/server/test/intake/sources` runs its tests too, and they pass (`long.slow.test.ts` is not in it and is not run).

## Read

- autobuild/SPEC.md Q40.252 and the table of KPIs; docs/KPI_LOG.md (head and last rows); tools/test/live.mjs
- packages/server/test/live/schedule-calendly.live.test.ts (the pattern) and intake-pipedrive.live.test.ts (what is printed); connectors/types/google.ts

## Owns

- packages/server/test/live/intake-google.live.test.ts (new); two lines with comments in .env.example
- rows in docs/KPI_LOG.md; docs/acceptance/suites.json and autobuild/kpi.json as the commands write them
- `- TIMPVGS10:` lines in docs/DECISIONS.md

## Do not change

Any file under a `src` folder, any other test. A failing command is reported, not worked around.

## Interfaces

**Live test** `live intake-google`: two describes, each skipped with one line on stderr when its variables are missing. Variables, empty in .env.example:
`INTAKE_GOOGLE_ACCESS_TOKEN` (an access token with both read scopes, made by hand, one hour long) and `INTAKE_GOOGLE_SPREADSHEET` (the link of a test
sheet). It builds the operations' requests, sends them through `egressFromEnv()` with the token as the secret `oauthAccessToken`, and settles what
"Not confirmed" in autobuild/reports/TIMPVGS01.md lists, as far as reading can: `check_access` is 404; the structure and first 20 rows; the order of blocks; a range
past the grid; a date with time; one page of contacts of size 2, its page token with another size; the sync token; `people/me` with this scope; the groups;
how long the page token and the sync token are. It prints
counts and statuses, never a cell, a name or the token.

**Readings** (the date of the day, step TIMPVGS10): KIMP20, KIMP21, KIMP22, one row each for both sources, with the figures out of
`.tmp/intake-sources/google_sheets.json` and `google_contacts.json` and the words "fake only: Google was not called"; K6 from its command,
which writes the row itself when `K6_STEP` names the step.

**Commands**, each quoted in the report with its exit code and time: `env -u INTAKE_GOOGLE_ACCESS_TOKEN -u INTAKE_GOOGLE_SPREADSHEET pnpm test:live intake-google`;
`pnpm test packages/server/test/intake/sources`; the type check of the gate note; `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`;
`K6_STEP=TIMPVGS10 pnpm kpi:k6 --gate`; the three phases; last `pnpm verify`, as the gate note says.

## Done when

- the live test runs without its variables, makes no request and exits 0
- docs/KPI_LOG.md has the four rows, and only rows were added
- all commands above exit 0, and the report has the line `Verify: exit 0 in <s> s`

## Out of scope

A live call; the documents (TIMPVGS11).
