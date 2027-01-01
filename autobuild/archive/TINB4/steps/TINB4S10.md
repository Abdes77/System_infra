# TINB4S10 · Acceptance run of the track

## Outcome

The track meets "A track is finished when" of `autobuild/CHAIN.md` and every KPI of
`autobuild/SPEC.md` on this branch, and the readings are recorded. Run, and record:

1. **The full `pnpm verify`: mandatory, one complete run, alone, to its end, with exit 0**, started as common file
   section 1 says, on a test database built anew (its point 0) and on the final tree: after it no code, test, tool or
   configuration changes, only the report and the files of readings; otherwise it is run again. The gate does not run it
   (about 3,500 s on the merged main, `docs/DECISIONS.md`, "TINB4S10, full verify"), and this step has no reviewer, so this run is the only proof:
   the report quotes from its log the last line (`exit 0 in <n> s`) and the counts of test files and of tests passed, failed and
   skipped, and holds `Verify: exit 0 in <n> s` with the same `<n>`. A run that was stopped, cut or put together from parts is not such a run.
   It is not run through `pnpm accept:run --only verify`: that suite stops at its fixed 1,000 s (`tools/accept/suites.json`, never raised).
   Then, one at a time, `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate`, each to its end, not through `accept:run`, whose suites stop at 240 s and 100 s
   (never raised): over that time and complete, the reading is written as "target met; <n> s, over the suite's <240 or 100> s: missed on time, complete run passed", never as in time.
   Then `K4_STEP=TINB4S10 pnpm accept:run --only test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k4,kpi:ai --strict`
   (all long: run them in the background and wait; `kpi:ai` because TINB4S06 changed the adapter it measures).
   If `git rev-parse --is-shallow-repository` says `true`, first run `git fetch --unshallow origin`:
   on a shallow clone `frozen:reviewed` fails on merge records of other tracks (T10D, TADN-F2).
   K1: 0 leaks; `tenant tables covered n of n` with `inbox_lead_assessments`, `inbox_merge_suggestions` and `inbox_identity_confirmations`; the nine new procedures
   (`inbox.settings.bindLeads`, `inbox.leads.settings.get`, `.set`, `inbox.leads.assessment.get`,
   `inbox.leads.assessNow`, `inbox.leads.suggestions.list`, `.accept`, `.dismiss`,
   `inbox.leads.merge`) and the jobs `inbox.leads.assess` and `inbox.leads.merge` covered (3
   tables, 9 procedures, 2 jobs more than `main`; `autobuild/reports/TINB4mergemain2.md` has the counts of the last merge: a later count is not lower). K2: 100 % with `part-36.test.ts`. K4: passes
   with tenant `3630` to `3638` and `3734` among the migrations it applies under load while they are not on `main`.
2. `K3_STEP=TINB4S10 K5_STEP=TINB4S10 K6_STEP=TINB4S10 pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`:
   not worse than `main` (a K3 reading without a ready record index is "not measured", never a reading).
3. The track's KPIs, full form, one at a time: `INBOX_KPI=1 pnpm test packages/server/test/inbox/leads/kpi.test.ts`
   (KINB10: at least 95 %, n as TINB4S06 reported), `INBOX_KPI=1 pnpm test packages/server/test/inbox/leads/write.test.ts`
   (KINB11: 100 assessments, 0 member values overwritten, 0 duplicate leads), `INBOX_KPI=1 pnpm test
   packages/server/test/inbox/leads/merge.test.ts` (KINB14: 200 people; channel-proven pairs one
   lead, 0 conversation-only merges, every interrupted merge finished with nothing lost). Then the two
   of the inbox this track changed: `INBOX_KPI=1 pnpm test packages/server/test/inbox/leads-channels.test.ts`
   (KINB13: every person one lead; it must pass) and KINB1 three times as `TINB4-common.md` section 6 says
   (recorded with its target; a p95 over 5 s is "missed" and a `FINDINGS:` line with the readings of the
   merge report beside it, not a reason to stop; while the test stops at 200 passes, measured in a copy as that section says).
4. `git diff --stat $(git merge-base origin/main HEAD) -- e2e` is empty (no browser test added: the track's
   screens come in its second run, common file section 7; and the 2,100 s cap). Against the merge base, because `main` may have moved on.
5. `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/findings.mjs --schema` exit 0;
   no finding of the track open at high.
6. Each independent review happened: `autobuild/reports/<id>.review.md` exists and is not empty for
   TINB4S01, S03, S04, S06, S06b, S06c, S06d, S07a, S07b, S08, S08b, S08c, S08d, S08e, S08f, S08g, S08h, S08i, S08j and S09 (a check of this step). The orchestrator writes
   the `| <id> |` rows of `autobuild/FABLE_OWED.TINB4.md`; you do not edit that file: list each
   missing row in the report under `For the orchestrator:`. A missing review report is reported,
   never written.
7. Each requirement of `autobuild/SPEC.md` (QINB.60 to QINB.71): one line in the report naming the
   test or file that proves it.
8. The time of the full `pnpm verify` on this branch against the 1,000 s of its acceptance suite and
   against TINB4S01's baseline, reported as measured (over 1,000 s it is "missed" on time, never "pass"); name the
   new test files that take longest (`node tools/test/count.mjs --slowest 15 .tmp/tinb4-verify-TINB4S10.json`).
   A time over the limit is a `FINDINGS:` line, not a reason to stop.

Write each reading, with target and verdict, as rows of `docs/KPI_LOG.md` (added lines only). A
missed KPI target is reported, not hidden, and does not stop the documents step. No new acceptance
suite is needed (the track's KPIs are vitest files); if one were, follow "Room in the acceptance
time budget" of `autobuild/CHAIN.md` (never raise a cap, never change `minPassed`). A suite that
times out is simply run again (`autobuild/CHAIN.md` "Keep going"); flaky tests outside the track and
timings near a limit go into the report under `FINDINGS:` for `autobuild/FINDINGS.md`. A failure
caused by this track's isolation, merge, write or migration code is **not** repaired here (those
paths are protected for this step): record it as an open finding in `docs/security/findings.json`
(the track's next number, `F-TINB4-<n>`, common file section 2) with its
`docs/HUMAN_TODO.md` item and report the step as not done.
Other repairs (a flaky wait in a test of this track) are made with a test.

## Read

- `autobuild/steps/TINB4-common.md` (all of it: the gate, the full verify, ids)
- `autobuild/CHAIN.md` "A track is finished when", "Room in the acceptance time budget", "Keep going"
- `autobuild/SPEC.md` "Requirements", "KPIs of this track"
- `tools/accept/run.mjs` lines 1-30 (options)

## Owns

- `docs/KPI_LOG.md` (lines); `autobuild/kpi.json` (written by the measurements); small repairs of
  this track's tests (never a KPI test's target or size); `docs/security/findings.json`,
  `findings.lock.json`, `docs/HUMAN_TODO.md` (open findings only)

## Do not change

- Every frozen file; `tools/accept/**`, `tools/kpi/**`, `tools/checks/**`, `playwright*.ts`,
  `e2e/**`; `autobuild/FABLE_OWED.TINB4.md`, `autobuild/FABLE_OWED.md`; the attack and matrix tests of TINB4S09; the KPI tests;
  `packages/server/src/inbox/**`, `packages/server/src/procedures/inbox.ts`,
  `packages/server/src/adapters/model.ts`, `packages/db/migrations/**`.

## Interfaces

- Reuse before port (rule 15): nothing is built here; a repair that would add code another part of
  main already has is a finding for the chain session, not a new copy.

## Done when

- the full `pnpm verify` of item 1 ran to its end and exited 0: the report has the line `Verify: exit 0 in <n> s` (the gate asks for it and
  does not run it again), the exit code and the test counts of the log, and the time as missed against 1,000 s if it is
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0 (the gate runs both to their end), and the acceptance command of item 1 exits 0
- the command of item 2 exits 0, each reading not worse than `main`
- the three KPI tests of item 3 and KINB13 pass, KINB1 is measured; `git diff --stat $(git merge-base origin/main HEAD) -- e2e` prints nothing
- `node tools/checks/frozen.mjs --reviewed` exits 0; every review report of item 6 exists; missing FABLE_OWED rows listed
- the report has the readings of K1-K7, KINB1, KINB10, KINB11, KINB13, KINB14, the verify time, the requirement lines and `FINDINGS:` (or "none")

## Out of scope

- The documents (TINB4S11); merging a newer `main` (the closing of the track session).

This step has no review: every reading but the full verify is a command the gate repeats; that one stands on the log the report quotes. The duplicate-of-main
check of the track is TINB4S09's review and TINB4S11's.
