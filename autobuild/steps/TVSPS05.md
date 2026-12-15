# TVSPS05 · The slowest test files by cause, until `pnpm verify` ends under 1,000 s

## Outcome

From this step on the gate runs the whole `pnpm verify` with the acceptance limit of 1,000 s
(`verify_timeout_s` of `autobuild/plan.json`, the `timeout` of suite `verify` in
`tools/accept/suites.json`; neither is raised, ever). After TVSPS02 to TVSPS04 the structure is
parallel and the two known slow tests are repaired; what is left is the cost of the slowest test
files. This step repairs them one by one, by cause, slowest first, until two whole `pnpm verify`
runs in a row end in **at most 900 s** on this machine (the margin that lets TVSPS06's three runs
in a row stay under 1,000 s), and never by doing less (QVSP.2, QVSP.4 of `autobuild/SPEC.md`).

**The loop.** Run `pnpm verify` in the background (`> .tmp/tvsp/s05-verify-<n>.log 2>&1`, blocking
waits of up to 9 minutes). Read where the time went: the phase lines (`verify: <label> ok in
<s> s`, TVSPS02) and `node tools/test/count.mjs --slowest 30 .tmp/verify` (files and single
tests). If the test phase is not what bounds verify, say what does and repair that. Take the
slowest file, find its cause by measuring it (alone and beside the suite: `tools/test/under-load.mjs`
of TVSPS04 works for a single test), repair the cause, prove the file still runs every test it
ran (`count.mjs --compare` against the baseline), then run verify again. Stop when two runs in a
row are at most 900 s; record every run (`Verify run <n>: <s> s` lines in the report, in order,
the last two being the stopping pair).

**Seen at planning** (vitest alone, 15 December, before TVSPS02 to TVSPS04; confirm with your own
numbers): the slowest files were `packages/server/test/isolation/procedures.test.ts` 82 s (503
tests), `packages/server/test/permissions/builder-grants.test.ts` 70 s (27 tests of about 8 s
each), `packages/records/test/index-plan.test.ts` 55 s, `packages/permissions/test/matrix/scopes.test.ts`
43 s, `packages/server/test/isolation/platform-api.test.ts` 43 s,
`packages/server/test/workflows/permissions.test.ts` 40 s; long single tests, several of which look like waits on real time:
`packages/jobs/test/tenant-drain.test.ts` 34 s (one test), `tools/db/prune-test-tenants.test.ts`
"cutoffs and the time limit" 22 s, `packages/jobs/test/worker.test.ts` heartbeat "every 10
seconds" 10 s, `packages/server/test/adapters/mail-socket.test.ts` greeting timeout 10 s,
`packages/jobs/test/schedules.test.ts` 12 s. The files' own times summed to 2,024 s.

**Causes and repairs that are allowed** (`docs/HOWTO.md`, "Write a test that runs beside the
whole suite", is the house rule):
- setup repeated per case that no case changes → once per file (`beforeAll`), keeping each case
  independent where cases do change it;
- a walk over every tenant or row of the shared database → narrowed to the file's own tenants
  (a mock of the tenant list that keeps the real query), as the HOWTO says;
- sleeping or polling on a real timer → an injected clock, fake timers, or waiting on the event
  itself;
- a whole inbox, folder or table read to find one item → read only what this test wrote
  (`readFakeInboxSince`);
- a server, a `tsx` process or a scratch database started per case → once per file, or from the
  template TVSPS03 provides;
- a slow query in product code that the test only exercises → a behaviour-identical repair,
  only outside `packages/permissions/src`, tenant access (`packages/db/src/tenant-db.ts`) and
  sign-in (`packages/server/src/auth`), never a migration; name each such file in the report
  line `Changed product files:` (or `none`).

**Never** (the gate checks most of it, the review the rest): fewer rounds, cases, rows, users or
table entries in a test; a removed or weaker assertion; a skip, `only`, `todo`, `skipIf`,
`fails`, retry or a timeout argument; a file renamed to `*.slow.test.ts` or moved out of the
vitest projects; a test moved into `tools/contract-pending.json`; a change to `vitest.config.ts`
or the global setup that makes a test run less. A file you split in two needs
`--moves` in your own compare run and a line `Moved: <old> -> <new>, <new>` in the report; the
gate's compare has no moves, so prefer repairing a file over splitting it.

## Read

- `autobuild/reports/TVSPS01.md` (`Slowest files:`, `Causes:`), `autobuild/reports/TVSPS03.md`,
  `autobuild/reports/TVSPS04.md`
- `docs/HOWTO.md`, section "Write a test that runs beside the whole suite"
- then only the files you repair and the helpers they call

## Owns

- the test files under `packages/*/test/`, `apps/**`, `tools/**` that you repair, and their test
  helpers (`packages/*/test/**/support.ts`, `packages/db/src/testing.ts`, scratch-database
  helpers)
- product source only as the allowed list above says
- `docs/DECISIONS.md`: lines `- TVSPS05: …` at the end (one per repaired file: cause, repair,
  seconds before and after)

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: `tools/accept/suites.json`, the
count tool and its baseline, `packages/permissions/src`, `packages/db/src/tenant-db.ts`,
`packages/server/src/auth`, frozen contract files (`packages/*/test/contract/**`,
`docs/contracts/**`), `.github/`, `e2e/`, `templates/`.

## Interfaces

- Consumes: `.tmp/verify/` reports and phase lines (TVSPS02), `count.mjs --slowest` and
  `--compare` (TVSPS01), `under-load.mjs` (TVSPS04), the template scratch databases if TVSPS03
  made them.
- Provides: a tree on which `pnpm verify` ends in at most 900 s here; TVSPS06 runs it three times.

## Done when

- `pnpm verify` exits 0 within the gate's 1,000 s, and right after it
  `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify` passes.
- The report has at least two `Verify run <n>: <seconds> s` lines, every one under 1,000 s and
  the last two at most 900 s, and one `Repaired: <file>: <cause> -> <repair>, <s> s -> <s> s`
  line per repaired file (if your first two runs are already at most 900 s, one line
  `Repaired: none: verify at <s> s and <s> s before any change` and the 5 slowest files with
  their cause, for the chain session).
- `packages/permissions/test/service.test.ts` still has `round < 150;` and `round < 300;`, and
  the gate's marker count (skip, only, todo, timeout, retry) has not grown.
- `pnpm test:split` (the same tests on three databases) ends within its acceptance limit of
  960 s (suite `test:split` of `tools/accept/suites.json`; 811 s on 12 December, likely over it
  now); the gate runs it with that limit. Report line `test:split: <s> s`.
- If a file under `packages/server/test/isolation`, `packages/server/test/permissions`,
  `packages/permissions/test` or `packages/records/test` changed, `pnpm kpi:k1 --gate` and
  `pnpm kpi:k2 --gate` pass (K1 and K2 are read from those suites; the gate runs them).
- The report has the line `Changed product files:` (files, or `none`).
- `docs/DECISIONS.md` ends with your `- TVSPS05:` lines.

Review focus (for the reviewer): compare every changed test file with its version at the plan commit (`git log --grep='^autobuild: plan for erp-final-TVSP'`): each assertion, case, round, row and table entry is still there and still checks the same thing; shared setup does not let one case see another's changes; every product change is behaviour-identical and outside the protected paths.

## Out of scope

- The verify runner, the licence check (TVSPS02); workers, projects and the global setup
  (TVSPS03) unless a file's cause is there, then say so in the report and repair it in that file's
  own setup; the two tests of TVSPS04; documents (TVSPS06); the CI workflow.
