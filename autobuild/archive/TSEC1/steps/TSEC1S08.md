# TSEC1S08 · Acceptance of track TSEC1

## Outcome

The track's acceptance commands pass on this machine and `docs/BUILD_REPORT.md` says what the
track did, what was measured and what is left to others. This step repairs nothing: the code
of TSEC1S01 to TSEC1S05 was reviewed independently and is not yours to change.

**1. Run** the commands under "Done when", one at a time, and note each result. If one fails
because of something this track built or because of anything else (a browser test, a KPI):
change nothing, report `STATUS: BLOCKED` with the command and the last thirty lines of its
output. A failure that says `permission denied to create temporary tables` means an app role
needs `TEMP` after all: say so in the first line of the reason. Never weaken a test or a check.

**2. Write** the section `## Final build, track TSEC1` at the very end of
`docs/BUILD_REPORT.md`, in the shape of the section `## Final build, track TCI`:

- one paragraph: what was wrong (a signed-in user's session could make a temporary type that a
  `SECURITY DEFINER` function then ran as the owner of every platform table; found by T14R's
  independent review), what changed (every function with a fixed search path ends it with
  `pg_temp` and names its types with their schema; a catalog test and a K1 case hold it there;
  `TEMP` revoked from `PUBLIC`, or kept and why), and that nothing visible changed in the app;
- the step table (`| Step | Title | Status |`, TSEC1S01 to TSEC1S08, titles from
  `autobuild/plan.json`); the status of TSEC1S06 and TSEC1S07 is read from their reports
  (`done`, or `blocked` or `not run` with one sentence why): this step does not depend on them;
- a table `| Command | Result |`: each acceptance command, its exit code, the date, and for
  the browser suite the count of passed tests;
- the readings, one line each, with the numbers from `autobuild/kpi.json` and the reports:
  `Isolation (K1 reading): 0 leaks over <n> cases, the case "definer functions ignore the
  caller's temporary types" included`; `Permission matrix (K2 reading): <n> of <n>`;
  `Upgrade under load (K4 reading): …`; `Functions that are definer or set a search path
  without pg_temp last, or with an unqualified type: 0 of <n> (platform) and <n> (tenant)`
  (from `autobuild/reports/TSEC1S04.md` and a run of the catalog test);
- a paragraph that starts `Not verified`: the hosted databases (the owner runs the statement
  of `docs/HUMAN_TODO.md` item 3.1 where `erp_migrator` does not own the database); GitHub's
  checks of the pull request;
- a paragraph `Left to the chain session`: every item of the lists "For the chain session" in
  the reports of TSEC1S01 to TSEC1S07 and their reviews, among them T14R's two functions and
  its tests that create temporary objects; and that `node tools/checks/report.mjs` failed
  before this track with `no row for suite kpi:jobs` (if it still does).

In your tables and lines the first cell or word is never a bare suite, KPI or requirement id
(`verify`, `test:e2e`, `K1`, `R1`): write the command or the words in full. The report check
takes the first row that starts with such an id.

## Read

- `autobuild/SPEC.md` ("KPIs of this track"); `autobuild/PLAN_REVIEW.md` ("Deviations")
- `autobuild/reports/TSEC1S01.md` to `TSEC1S07.md` and the `.review.md` files: status,
  deviations, the lists "For the chain session"
- `docs/BUILD_REPORT.md` from the line `## Final build, track TCI` to the next `## ` heading
  (the shape), and its last 20 lines
- `autobuild/kpi.json` (entries K1, K2, K4) after the runs

Rule 14 of `autobuild/RULES.md` does not come into play: no code is written.

## Owns

- `docs/BUILD_REPORT.md` (the new section at the end only)
- `docs/DECISIONS.md`: a line `- TSEC1S08: …` at the very end, only if you decided something
- `autobuild/kpi.json` and `docs/KPI_LOG.md` are written by the KPI commands themselves

## Do not change

- Everything under `packages/`, `apps/`, `tools/`, `e2e/`, `templates/`; `docs/contracts/**`;
  `docs/security/**`; `docs/acceptance/**` (run no `pnpm accept:run`; `main`'s entries stay);
  the documents of TSEC1S07; `docs/HUMAN_TODO.md`.

## Interfaces

- Consumes: everything the track built.
- Provides: the section the track's pull request is written from, and in your report the list
  "For the chain session".

## Done when

Before the commands: `pg_ctlcluster 16 main start`. The gate runs every command below again,
the browser suite included. The browser suite takes up to half an hour: start it first, in the
background, `mkdir -p .tmp && (pnpm test:e2e > .tmp/tsec1-e2e.log 2>&1; echo "exit=$?" >> .tmp/tsec1-e2e.log) &`,
and wait for it with
`timeout 540 sh -c 'until grep -q "^exit=" .tmp/tsec1-e2e.log; do sleep 20; done'`, repeated
until it returns 0. Run nothing else that starts servers until it has ended (the KPI commands
do); never `playwright install`; stop every server you started.

- `pnpm verify` exits 0
- `pnpm test:e2e` exits 0 with at least as many passed tests as `minPassed` of `test:e2e` in
  `tools/accept/suites.json` and no failed, flaky, skipped or not-run test
- `pnpm kpi:k1 --gate` exits 0 and `pnpm kpi:k2 --gate` exits 0
- `K4_STEP=TSEC1S08 pnpm kpi:k4 --gate` exits 0 (the track adds migrations)
- `pnpm test packages/db/test/security` passes;
  `pnpm test:split packages/db/test packages/server/test/isolation/definer-temp-types.test.ts`
  passes; `pnpm test:contract packages/server/test/isolation/definer-temp-types.test.ts` passes
- The case still goes red when the hole comes back: the gate's check 5
  (`node -e 'console.log(require("./autobuild/plan.json").steps[7].checks[4].cmd)' | sh`) makes
  a copy of the test database, puts the whole old `platform_api.usage_add` of
  `packages/db/migrations/platform/0003_platform_api.sql` back there (old path and bare types;
  the old path alone reopens nothing once the types carry their schema), and requires the case
  to fail naming that function
- `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed` and
  `node tools/checks/findings.mjs --schema` exit 0
- `docs/BUILD_REPORT.md` ends with the section `## Final build, track TSEC1`, which holds
  `TSEC1S08`, `pg_temp`, `Not verified`, `Left to the chain session`, `pnpm kpi:k1 --gate` and
  `pnpm test:e2e`; `git status --short` shows only paths under "Owns" and your report, and the
  report gives each command with its result

## Out of scope

- The merge of `main`, the pull request, a second run of the suites after the merge and
  GitHub's checks: the track session does them after this step (`autobuild/CHAIN.md`).
- K3, K5, K6 and K7: the track touches neither lists, sign-up nor the client shell; `main`'s
  readings stand. A fourth planted leak in `pnpm kpi:k1:selftest`: not built (check 5 above
  stands in for it at acceptance).
