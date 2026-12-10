# TRST1S12a · Acceptance: the track's commands and KPI readings

## Outcome

The readings that decide whether track TRST1 is finished exist, from the commands of the spec's
KPI table and of `autobuild/CHAIN.md` "A track is finished when", written by the tools
themselves into `docs/acceptance/suites.json`, `autobuild/kpi.json` and `docs/KPI_LOG.md`.

Run, in this order (each long command in the background, waiting for it; never two browser or
rehearsal runs at the same time; stop every server you start):
1. `pnpm accept:run --only verify,test:e2e,test:split,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`
   (about two hours), then `node tools/kpi/validate.mjs --pass K1 --pass K2 --pass K4`.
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
   `node tools/accept/run.mjs --floor` (the browser floor is unchanged: this track adds no
   browser test).

When a command fails, find the cause. A fault in this track's own code (`packages/db/src`
restore files, `packages/server-admin/src/restore/**`, `auth/tenant-restore.ts`,
`procedures/tenant-restore.ts`, `jobs/tenant-restore.ts`, `tools/tenant-restore/**`,
`tools/rehearse/tenant-restore.ts`) is fixed there, with the test that shows it, and every
command is run again. Tests, checks, KPI tools, documents and anything outside the track are not
changed: a failure caused outside the track goes into the report for the chain session
(`autobuild/CHAIN.md` rule 7) and the step is `BLOCKED` only if a gate below fails.

Report (`autobuild/reports/TRST1S12a.md`): one line per command with its result, and the lines
`Suites:`, `KR1:`, `KR2:`, `KR3:`, `KR4:`, `K1:`, `K2:`, `K3:`, `K4:`, `K5:`, `K6:`, `K7:`,
`Browser:`, `Frozen:` with the reading and the verdict, and `Fixes:` (or "none").

## Read

- `autobuild/SPEC.md` section "KPIs of this track"
- `autobuild/CHAIN.md` sections "A track is finished when" and "Browser suite at its limit"
- `tools/accept/run.mjs` lines 1-20, `tools/kpi/k3-compare.mjs` lines 1-20

## Owns

- fixes inside the track's own code listed above (none expected)
- what the tools write: `docs/acceptance/**`, `autobuild/kpi.json`, `docs/KPI_LOG.md`

## Do not change

- Every test (the track's and all others), `tools/kpi`, `tools/checks`, `tools/accept/run.mjs`,
  `tools/accept/suites.json`, `e2e`, frozen files, migrations, the shared documents
  (`docs/ARCHITECTURE.md`, `HOWTO.md`, `RUNBOOK.md`, `THREAT_MODEL.md`, `BUILD_REPORT.md`,
  `HUMAN_TODO.md`).

## Done when

- `pnpm verify` exits 0
- `pnpm accept:run --only verify,test:e2e,test:split,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` exits 0 and `node tools/kpi/validate.mjs --pass K1 --pass K2 --pass K4` exits 0
- the KR test commands of item 2 pass on both targets
- `pnpm rehearse:tenant-restore --gate --log` exits 0
- `pnpm kpi:k3` ran and `k3-compare` says not worse
- `pnpm kpi:k5 --gate && pnpm kpi:k6 --gate && pnpm kpi:k7 --gate` exit 0
- `node tools/checks/frozen.mjs --reviewed && node tools/checks/e2e-gate.mjs --reviewed && node tools/accept/run.mjs --floor` exit 0
- no `erp_rstcap_...`, `erp_rstrun_...` or `erp_trst1_...` database is left; every server stopped

## Out of scope

- Documents (TRST1S13); raising the browser floor; adding suites to `tools/accept/suites.json`.
