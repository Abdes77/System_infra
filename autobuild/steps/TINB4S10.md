# TINB4S10 · Acceptance run of the track

## Outcome

The track meets "A track is finished when" of `autobuild/CHAIN.md` and every KPI of
`autobuild/SPEC.md` on this branch, and the readings are recorded. Run, and record:

1. `K4_STEP=TINB4S10 pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`
   (long: run it in the background and wait). K1: 0 leaks; `tenant tables covered n of n` with
   `inbox_lead_assessments` and `inbox_merge_suggestions`; the nine new procedures
   (`inbox.settings.bindLeads`, `inbox.leads.settings.get`, `.set`, `inbox.leads.assessment.get`,
   `inbox.leads.assessNow`, `inbox.leads.suggestions.list`, `.accept`, `.dismiss`,
   `inbox.leads.merge`) and the jobs `inbox.leads.assess` and `inbox.leads.merge` covered (2
   tables, 9 procedures, 2 jobs more than `main`). K2: 100 % with `part-36.test.ts`. K4: passes
   with tenant `3630` and `3631`.
2. `K3_STEP=TINB4S10 K5_STEP=TINB4S10 K6_STEP=TINB4S10 pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`:
   not worse than `main` (a K3 reading without a ready record index is "not measured", never a reading).
3. The track's KPIs, full form, one at a time: `INBOX_KPI=1 pnpm test packages/server/test/inbox/leads/kpi.test.ts`
   (KINB10: at least 95 %, n as TINB4S06 reported), `INBOX_KPI=1 pnpm test packages/server/test/inbox/leads/write.test.ts`
   (KINB11: 100 assessments, 0 member values overwritten, 0 duplicate leads), `INBOX_KPI=1 pnpm test
   packages/server/test/inbox/leads/merge.test.ts` (KINB14: 200 people; channel-proven pairs one
   lead, 0 conversation-only merges, every interrupted merge finished with nothing lost).
4. `git diff --stat origin/main -- e2e` is empty (no browser test added; rule 16 and the 2,100 s cap).
5. `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/findings.mjs --schema` exit 0;
   no finding of the track open at high.
6. Each independent review happened: `autobuild/reports/<id>.review.md` exists and is not empty for
   TINB4S01, S03, S04, S06, S07a, S07b, S08 and S09 (a check of this step). The orchestrator writes
   the `| TINB4 | <id> |` rows of `autobuild/FABLE_OWED.md`; you do not edit that file: list each
   missing row in the report under `For the orchestrator:`. A missing review report is reported,
   never written.
7. Each requirement of `autobuild/SPEC.md` (QINB.60 to QINB.71): one line in the report naming the
   test or file that proves it.
8. The time of `pnpm verify` on this branch against its 1,000 s limit, read from the accept run
   (the gate does not run verify separately for this step), against TINB4S01's baseline; name the
   new test files that take longest (`node tools/test/count.mjs --slowest 15 .tmp/verify/vitest.json`).
   A time near the limit is a `FINDINGS:` line, not a reason to stop.

Write each reading, with target and verdict, as rows of `docs/KPI_LOG.md` (added lines only). A
missed KPI target is reported, not hidden, and does not stop the documents step. No new acceptance
suite is needed (the track's KPIs are vitest files); if one were, follow "Room in the acceptance
time budget" of `autobuild/CHAIN.md` (never raise a cap, never change `minPassed`). A suite that
times out is simply run again (`autobuild/CHAIN.md` "Keep going"); flaky tests outside the track and
timings near a limit go into the report under `FINDINGS:` for `autobuild/FINDINGS.md`. A failure
caused by this track's isolation, merge, write or migration code is **not** repaired here (those
paths are protected for this step): record it as an open finding in `docs/security/findings.json`
(next free id, as TINB4S09) with its `docs/HUMAN_TODO.md` item and report the step as not done.
Other repairs (a flaky wait in a test of this track) are made with a test.

## Read

- `autobuild/CHAIN.md` "A track is finished when", "Room in the acceptance time budget", "Keep going"
- `autobuild/SPEC.md` "Requirements", "KPIs of this track"
- `tools/accept/run.mjs` lines 1-30 (options)

## Owns

- `docs/KPI_LOG.md` (lines); `autobuild/kpi.json` (written by the measurements); small repairs of
  this track's tests (never a KPI test's target or size); `docs/security/findings.json`,
  `findings.lock.json`, `docs/HUMAN_TODO.md` (open findings only)

## Do not change

- Every frozen file; `tools/accept/**`, `tools/kpi/**`, `tools/checks/**`, `playwright*.ts`,
  `e2e/**`; `autobuild/FABLE_OWED.md`; the attack and matrix tests of TINB4S09; the KPI tests;
  `packages/server/src/inbox/**`, `packages/server/src/procedures/inbox.ts`,
  `packages/server/src/adapters/model.ts`, `packages/db/migrations/**`.

## Interfaces

- Reuse before port (rule 15): nothing is built here; a repair that would add code another part of
  main already has is a finding for the chain session, not a new copy.

## Done when

- the command of item 1 exits 0 (it runs `pnpm verify`; run it in the background)
- the command of item 2 exits 0, each reading not worse than `main`
- the three KPI tests of item 3 pass; `git diff --stat origin/main -- e2e` prints nothing
- `node tools/checks/frozen.mjs --reviewed` exits 0; every review report of item 6 exists; missing FABLE_OWED rows listed
- the report has the readings of K1-K7, KINB10, KINB11, KINB14, the verify time, the requirement lines and `FINDINGS:` (or "none")

## Out of scope

- The documents (TINB4S11); merging `main` (the closing of the track session).

This step has no review: every reading is a command the gate repeats. The duplicate-of-main
check of the track is TINB4S09's review and TINB4S11's.
