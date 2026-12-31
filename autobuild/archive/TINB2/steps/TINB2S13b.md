# TINB2S13b · Acceptance: the finishing commands, K1–K7, KINB1, KINB4–KINB6, KINB13, verify under 1,000 s

## Outcome

**Already measured, do not run again.** TINB2S13 ran everything on 22 December 2026 on the same code
but for two table cells of a staff page (TINB2S13a). Its report is
`autobuild/reports/TINB2S13.first.md`; its readings (K1 to K7, KINB1, KINB4 to 6, KINB13) are already in
`docs/KPI_LOG.md`, `autobuild/kpi.json` and `docs/acceptance/suites.json`, and hold. You run only: item 1's
full `pnpm verify`; `pnpm accept:run --only test:e2e --strict`; items 4 to 6. Items 2, 3, 7, 8 and 9 and
the KPI table: take them over from the first report, saying so. The gate of this step runs all KPI
suites again by itself. K4 failed once with one `ECONNRESET` of 5,116 requests and passed on the
rerun: report both.


The track meets "A track is finished when" of `autobuild/CHAIN.md` and every KPI of
`autobuild/SPEC.md` (plus KINB1 of the must-close points) on this branch, and the readings are
recorded. Run, one at a time, the long ones in the background, and record:

1. One full `pnpm verify`, alone on the machine, in the background, to its end. Report the line
   `Verify: exit 0 (<seconds> s, <files> files, <tests> passed, <skipped> skipped)` at the start of
   a line. `main`'s own verify takes 1,150 to 1,370 s and more on such a machine
   (`autobuild/COORDINATION.md` section 7), so over 1,000 s with every test passing is a note in the
   report and in `docs/KPI_LOG.md`, not a failure (OWNER line of 18 December 2026,
   `docs/DECISIONS.md`); one failing test is a failure. **Never raise a limit**, loosen, skip or
   remove a test. `verify` is left out of `accept:run` because that suite stops it at 1,000 s;
   GitHub's `verify` on the pull request is the full run that gates the merge.
   Then `K4_STEP=TINB2S13b pnpm accept:run --only test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,egress:attacks,connectors:leak,kpi:k1,kpi:k2,kpi:k4 --strict`.
   - K1: 0 leaks, `tenant tables covered n of n` with `inbox_widget_sessions` and
     `inbox_wa_templates`, every `inbox.*` procedure (with `inbox.channels.verify`,
     `inbox.whatsapp.templates.list`, `.sync`, `inbox.widget.rotateKey`), the jobs
     `inbox.media.fetch` and `inbox.whatsapp.templates.sync`. `k1.mjs` counts no routes: name the
     `TINB2 attack` cases that prove the Meta and widget routes.
   - K2: 100 %, with `part-36.test.ts`. K4: passes with tenant `3610`–`3617` and platform `3610`.
2. `K3_STEP=TINB2S13b K5_STEP=TINB2S13b K6_STEP=TINB2S13b pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`:
   not worse than `main` (a K3 reading without a ready record index is "not measured", never a
   reading; compare with `main`'s rows of `docs/KPI_LOG.md`).
3. The inbox KPIs, full form, one at a time: `INBOX_KPI=1 pnpm test <file>` for
   `packages/server/test/inbox/kpi.test.ts` (KINB1: every job run `done`, targets of TINB),
   `meta/kpi.test.ts` (KINB4), `send/window.test.ts` (KINB5), `widget/tokens.test.ts` (KINB6),
   `leads-channels.test.ts` (KINB13).
4. `git diff --stat origin/main -- e2e` is empty (no browser test; the 2,100 s cap untouched).
5. `node tools/checks/frozen.mjs --reviewed` exits 0 (the records.md change of TINB2S08a has its
   record line and review); `node tools/checks/findings.mjs --schema` exits 0; no finding of the
   track open at high.
6. Each review owed to Fable happened on Opus: `autobuild/reports/<id>.review.md` exists and is not
   empty, and `autobuild/FABLE_OWED.md` has the step's row, for TINB2S01, S15a, S15b, S16, S02,
   S03, S04, S06, S08a, S09, S18, S10 and S12 (no exemption; the step's last check runs this list).
7. The eight must-close points of `autobuild/SPEC.md`: one line each naming the test that proves
   it (TINB2S16 item 1 and TINB2S10 for Meta accounts; TINB2S15b items 2 and 5, TINB2S15a items 3, 4 and 6; TINB2S17 items 7, 8).
8. Each requirement QINB.20 to QINB.39 of `autobuild/plan.json`: one line naming the test or file
   that proves it.
9. The reuse decisions: list every `docs/DECISIONS.md` line of this track that starts "reuse
   existing" (`grep -n 'TINB2S.*reuse existing' docs/DECISIONS.md`).

Write each reading, with target and verdict, as rows of `docs/KPI_LOG.md` (added lines only). A
missed KPI target is reported, not hidden, and does not stop the documents step. A failure caused
by this track's isolation, route, connector, record-store or migration code is **not** repaired
here (those paths are protected for this step): record it as an open finding in
`docs/security/findings.json` with its `docs/HUMAN_TODO.md` item and report the step as not done.
Other repairs (a flaky wait in a test of this track) are made with a test, never by loosening.

Reuse before port (rules 14 and 15, `autobuild/RULES.md`): a repair reuses the code `main` and
this track already have; a duplicate implementation is a MUST finding for TINB2S14's reviewer and the chain session.

The merge of `main` (22 December 2026), its repairs and its independent review are in
`autobuild/reports/TINB2.merge.md` and `TINB2.merge.review.md`; the review's first line must be
`VERDICT: PASS`. The repairs of its findings are in `TINB2.review-repairs.md`. If the K1 gate shows a failed case, write its exact name and output into the report.

## Read

- `autobuild/CHAIN.md` "A track is finished when", "Browser suite at its limit"; `autobuild/SPEC.md` "KPIs of this track", "Must-close points handed over by TINB"
- `tools/accept/run.mjs` lines 1–30 (options); `tools/accept/suites.json` (the `verify` entry)

## Owns

- `docs/KPI_LOG.md` (lines), `autobuild/kpi.json` and `docs/acceptance/suites.json` (written by the measurements); small repairs of this track's tests; `docs/security/findings.json`, `findings.lock.json`, `docs/HUMAN_TODO.md` (open findings only)

## Do not change

- Every frozen file; `tools/accept/**`, `tools/kpi/**`, `tools/checks/**`, `tools/verify.mjs`, `playwright*.ts`, `e2e/**`; the attack and matrix tests; `packages/server/src/inbox/**`, `routes/inbox-hooks.ts`, `procedures/inbox.ts`, `packages/server/src/connectors/**`, `packages/records/src/**`, `packages/db/migrations/**`.

## Done when

- the report has the line `Verify: exit 0 (...)` of one full `pnpm verify`; `node tools/verify.mjs --only typecheck`, `lint` and `check` exit 0
- the `accept:run --only test:e2e,… --strict` command of item 1 exits 0
- the five KINB tests pass with `INBOX_KPI=1`; `git diff --stat origin/main -- e2e` prints nothing
- `node tools/checks/frozen.mjs --reviewed` exits 0; every review report of item 6 exists
- the report has the readings of K1–K7, KINB1, KINB4–6, KINB13, the must-close lines, the requirement lines and the reuse list

## Out of scope

- The documents (TINB2S14); merging `main` (the closing of the track session).

This step has no review (`autobuild/plan.json`): it only re-runs the gates, and its checks prove
it. A repair here is a small test repair only; anything more is reported, not made.
