# TINTS14 · Acceptance run of the track

## Outcome

The track meets "A track is finished when" of `autobuild/CHAIN.md` and every KPI of
`autobuild/SPEC.md` on this branch, and the readings are recorded. Run, and record (the gate runs
`pnpm verify` itself, so it is not in the suite list):

1. `K4_STEP=TINTS14 pnpm accept:run --only test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`
   (long: run it in the background and wait). K1: 0 leaks, `tenant tables covered n of n` with
   `integration_sync_rules` and `integration_events`, the seven `integrations.*` procedures, the
   jobs `integrations.plan`, `integrations.deliver` and `integrations.sweep`. K2: 100 %. K4:
   passes with tenant `3750`, `3751`, `3752`.
2. `pnpm accept:run --only connectors:leak,egress:attacks` (the track changed `callConnector`).
3. `K3_STEP=TINTS14 K5_STEP=TINTS14 K6_STEP=TINTS14 pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`:
   not worse than `main` (a K3 reading without a ready record index is "not measured", never a
   reading).
4. KINT1: `INTEGRATIONS_KPI=1 pnpm test packages/server/test/integrations/deliver.test.ts` (500
   events, each planned once and pushed once, forced failures retried, 0 duplicate vendor
   objects). The full run needs `INTEGRATIONS_KPI=1` (TINTS09); say so.
5. KINT2: `pnpm test packages/server/test/integrations/adapters.test.ts` (at least 10 `HubSpot:`,
   7 `GoHighLevel:` and 6 `Housecall Pro:` cases).
6. `git diff --stat origin/main...HEAD -- e2e` is empty (no browser test added; the 2,100 s cap
   untouched).
7. The latest GitHub `e2e` run: `gh api "repos/Abdes77/System_infra/actions/runs?branch=main&per_page=5"`
   and its jobs; write what it says (or that GitHub started no jobs) in the report.
8. `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/findings.mjs --schema` exit 0;
   no finding of the track open at high.
9. Each review happened: for TINTS01 to TINTS11 and TINTS13, `autobuild/reports/TINTS<nn>.review.md`
   exists and is not empty, or `autobuild/state.json` records the step's review as `applied` or
   `dropped` (a dropped review is listed in the report as not reviewed). `autobuild/FABLE_OWED.md`
   has the rows of TINTS01, 04, 08, 09, 10 and 13; add a missing row yourself in the table's
   format, naming the step's commits, and say so in the report.
10. Each requirement Q37.70 to Q37.78: one line in the report naming the test or file that proves
    it; and the reuse decisions: `grep -E '^- TINTS[0-9]+: reuse existing ' docs/DECISIONS.md`
    quoted in the report.

Write each reading, with target and verdict, as rows of `docs/KPI_LOG.md` (added lines only). A
missed KPI target is reported, not hidden, and does not stop the documents step. A failure caused
by this track's isolation, permission, connector or migration code is **not** repaired here
(those paths are protected for this step): record it as an open finding in
`docs/security/findings.json` with its `docs/HUMAN_TODO.md` item, and report `STATUS: BLOCKED`
naming the finding. Other repairs (a flaky wait in a test of this track) are made with a test.

## Rules for this step

- Reuse before port and builder rule 14 apply to any repair; a duplicate of existing code is a
  defect. No own AI harness; no UI (rule 16); `e2e/**` untouched.

## Read

- `autobuild/CHAIN.md` "A track is finished when"; `autobuild/SPEC.md` "Requirements", "KPIs of this track"
- `tools/accept/run.mjs` lines 1–30 (options)

## Owns

- `docs/KPI_LOG.md` (lines); `autobuild/kpi.json` (written by the measurements); `autobuild/FABLE_OWED.md`
  (missing rows of item 9 only); small repairs of this track's tests; `docs/security/findings.json`,
  `findings.lock.json`, `docs/HUMAN_TODO.md` (open findings only)

## Do not change

- Every frozen file; `tools/accept/**`, `tools/kpi/**`, `tools/checks/**`, `playwright*.ts`,
  `e2e/**`; `packages/server/test/isolation/integrations.test.ts`; `packages/server/src/integrations/**`,
  `packages/server/src/procedures/integrations.ts`, `packages/server/src/connectors/**`,
  `packages/db/migrations/**`.

## Done when

- `pnpm verify` exits 0 (run it in the background)
- the `accept:run --strict` command of item 1 exits 0, and those of items 2 and 3 run to the end
- KINT1 (full) and KINT2 pass; `git diff --stat origin/main...HEAD -- e2e` prints nothing
- `node tools/checks/frozen.mjs --reviewed` exits 0; item 9 holds
- the report has the readings of K1–K7, KINT1, KINT2, the GitHub `e2e` run, the requirement lines and the reuse lines

## Out of scope

- The documents (TINTS15); merging `main` (the closing of the track session).
