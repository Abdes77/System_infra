# TRST1S12ab · Acceptance: the track's commands and KPI readings

## Outcome

The readings that decide whether track TRST1 is finished exist, from the commands of the spec's
KPI table and of `autobuild/CHAIN.md` "A track is finished when", written by the tools themselves
into `docs/acceptance/suites.json`, `autobuild/kpi.json` and `docs/KPI_LOG.md`.

This replaces TRST1S12a, whose strict run failed on two suites only (`autobuild/failed/` or
`autobuild/reports/TRST1S12a.md` holds its report): `verify` timed out at its 1000 s limit, which
TRST1S12aa fixed by making the restore tests cheaper (its report gives the verify times), and
`test:split`, which is not in the spec's acceptance list (`autobuild/SPEC.md`, step outline, row
TRST1S12) and fails for causes outside this track: `packages/server/test/isolation/client-functions.test.ts`
case CF-9 fails on split every time (SQLSTATE `3F000`: the split platform database
`erp_test_platform` has no `tenant_fn` schema, where the test expects `42501`; T01A's test), and the
whole suite takes about 14 minutes against the 600 s limit that `tools/accept/suites.json` gives it
(the suite grew from 200 to about 693 files). So the strict list is the spec's list plus the plan's
additions `e2e-gate:reviewed` and `staff-roles`, without `test:split`; `test:split` runs once for
information (item 7).

The whole run takes about one hour of suites plus K3; run each long command once, in the
background, waiting for it; never two browser or rehearsal runs at the same time; stop every
server you start.

1. `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,staff-roles --strict`
   (this runs `pnpm verify` too; the step skips the gate's separate verify), then
   `node tools/kpi/validate.mjs --pass K1 --pass K2 --pass K4`.
2. KR1 to KR3: `pnpm test packages/server-admin/test/restore/other-tenants.test.ts packages/db/test/tenant-tables.test.ts packages/server-admin/test/restore/outside.test.ts`
   and the same with `pnpm test:split`.
3. KR1, KR2, KR4: `pnpm rehearse:tenant-restore --gate --log`.
4. K3 not worse than at the start: `pnpm kpi:k3`, then
   `base=$(git log --reverse --format=%H --grep="^autobuild: plan for erp-final-TRST1" | head -1); node tools/kpi/k3-compare.mjs --base "${base:-HEAD}~1" --rounds 3`
   (the parent of the plan commit is the track's start). A K3 reading without a ready record
   index is "not measured", never a reading (`autobuild/CHAIN.md`).
5. K5 to K7 (at target at the start, so `--gate` means not worse): `pnpm kpi:k5 --gate`,
   `pnpm kpi:k6 --gate`, `pnpm kpi:k7 --gate`.
6. `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`,
   `node tools/accept/run.mjs --floor` (the browser floor is unchanged: no new browser test).
7. For information only, once, after the accept run (never beside another long run):
   `pnpm test:split --reporter=default --reporter=json --outputFile.json=<scratchpad>/split.json`,
   timed. It is not a pass condition of this step. Write into the report the line `Split:` with the
   exit code, the time, the failed files and tests, and the line `Split TRST1:` saying whether every
   TRST1 test file passes on split (the files under `packages/server-admin/test/restore`,
   `packages/db/test/restore`, `packages/db/test/snapshot*.test.ts`, `packages/db/test/tenant-tables.test.ts`,
   `tools/tenant-restore`, `packages/server/test/isolation/tenant-restore.test.ts`; name any that
   fails, with the cause). The result does not change this step's status: a TRST1 file that fails
   on split gets a diagnosis in the report (the cause, the file and line, the fix you propose),
   marked as the track's. CF-9, `F-14-logo-only.test.ts` and the suite's time limit are another
   track's: report them under `For the chain session:` (the cause and the proposed fix as
   TRST1S12a's report gave them), do not fix them.
8. `docs/DECISIONS.md`: append one line `- TRST1S12ab: ...` saying that `test:split` was dropped from
   the strict list of the accept run because it is not in the spec's acceptance list and fails for
   causes outside the track (CF-9 of `client-functions.test.ts` on split, SQLSTATE `3F000`, no
   `tenant_fn` in the split platform database; the suite's 600 s limit against about 14 minutes),
   and that it ran once for information with the result in `autobuild/reports/TRST1S12ab.md`.

The local test databases grow with every run. Before the accept run you may reset them once, as an
environment action (no committed change) while nothing else runs: as the local superuser drop
exactly `erp_test`, `erp_test_platform`, `erp_test_tenant`, `erp_test_tenant_b`
(`drop database ... with (force)`), then `pnpm db:setup`, `pnpm db:migrate --target test`,
`pnpm db:migrate --target split`. Say in the report whether you did (`Reset:` with `erp_test`'s size
before).

When a command fails, find the cause and write it down. You may change only
`tools/rehearse/tenant-restore.ts`, the output lines of `tools/tenant-restore/cli.ts`, the files
the tools write (`docs/acceptance/**`, `autobuild/kpi.json`, `docs/KPI_LOG.md`) and your one line in
`docs/DECISIONS.md`. A cause in
the restore's security code (engine, stage, swap, count, sources, auth phase, procedures, job,
`packages/db` restore and snapshot files, migrations) or in a test is **not** fixed here: end with
`STATUS: BLOCKED` and a diagnosis (failing command, the cause, the file and line, the fix you
propose), so the rescue makes a reviewed fix step. A failure caused outside the track goes into
the report for the chain session (`autobuild/CHAIN.md` rule 7).

Report (`autobuild/reports/TRST1S12ab.md`): one line per command with its result, and the lines
`Suites:`, `KR1:`, `KR2:`, `KR3:`, `KR4:`, `K1:`, `K2:`, `K3:`, `K4:`, `K5:`, `K6:`, `K7:`,
`Browser:`, `Frozen:`, `Split:`, `Split TRST1:` with the reading and the verdict, `Reset:`,
`For the chain session:` (failures outside the track, or "none") and `Fixes:` (or "none").

## Read

- `autobuild/SPEC.md` section "KPIs of this track"
- `autobuild/CHAIN.md` sections "A track is finished when" and "Browser suite at its limit"
- `tools/accept/run.mjs` lines 1-20, `tools/kpi/k3-compare.mjs` lines 1-20
- `autobuild/reports/TRST1S12a.md` (or `autobuild/failed/`), section "Diagnosis of the two failing
  suites"; `autobuild/reports/TRST1S12aa.md`, the `Verify` lines

## Owns

- `tools/rehearse/tenant-restore.ts`, the output lines of `tools/tenant-restore/cli.ts`
- what the tools write: `docs/acceptance/**`, `autobuild/kpi.json`, `docs/KPI_LOG.md`
- `docs/DECISIONS.md` (one line appended)

## Do not change

- The restore's security code listed above, every test, `tools/kpi`, `tools/checks`,
  `tools/accept/run.mjs`, `tools/accept/suites.json`, `e2e`, frozen files, migrations, the shared
  documents (`docs/ARCHITECTURE.md`, `HOWTO.md`, `RUNBOOK.md`, `THREAT_MODEL.md`,
  `BUILD_REPORT.md`, `HUMAN_TODO.md`).

## Done when

- `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,staff-roles --strict` exits 0 and `node tools/kpi/validate.mjs --pass K1 --pass K2 --pass K4` exits 0
- the KR test commands of item 2 pass on both targets
- `pnpm rehearse:tenant-restore --gate --log` exits 0
- `pnpm kpi:k3` ran and `k3-compare` says not worse
- `pnpm kpi:k5 --gate && pnpm kpi:k6 --gate && pnpm kpi:k7 --gate` exit 0
- `node tools/checks/frozen.mjs --reviewed && node tools/checks/e2e-gate.mjs --reviewed && node tools/accept/run.mjs --floor` exit 0
- `pnpm test:split` ran once; the report has the `Split:` and `Split TRST1:` lines
- the `- TRST1S12ab:` line is in `docs/DECISIONS.md`
- no `erp_rstcap_...`, `erp_rstrun_...` or `erp_trst1_...` database is left; every server stopped

## Out of scope

- Documents (TRST1S13); raising the browser floor; adding suites to `tools/accept/suites.json`.
- Fixing CF-9, `F-14-logo-only.test.ts` or any suite limit (another track's; report them).
