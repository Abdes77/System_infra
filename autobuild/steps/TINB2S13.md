# TINB2S13 · Acceptance: the finishing commands, K1–K7, KINB1, KINB4–KINB6, KINB13, verify under 1,000 s

## Outcome

The track meets "A track is finished when" of `autobuild/CHAIN.md` and every KPI of
`autobuild/SPEC.md` (plus KINB1 of the must-close points) on this branch, and the readings are
recorded. Run, one at a time, the long ones in the background, and record:

1. `K4_STEP=TINB2S13 pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,egress:attacks,connectors:leak,kpi:k1,kpi:k2,kpi:k4 --strict`.
   - `verify` runs under its 1,000 s limit of `tools/accept/suites.json` (`timeout: 1000`). **Never
     raise a limit** (that file, `tools/verify.mjs`, a vitest timeout, a test's size): if `verify`
     takes 1,000 s or more, stop, report `STATUS: BLOCKED` with the measured seconds and the
     slowest new test files of this track (`pnpm test --reporter=verbose` timings of
     `packages/server/test/inbox/**`), so the session pauses and tells the chain session.
   - K1: 0 leaks, `tenant tables covered n of n` with `inbox_widget_sessions` and
     `inbox_wa_templates`, every `inbox.*` procedure (with `inbox.channels.verify`,
     `inbox.whatsapp.templates.list`, `.sync`, `inbox.widget.rotateKey`), the jobs
     `inbox.media.fetch` and `inbox.whatsapp.templates.sync`. `k1.mjs` counts no routes: name the
     `TINB2 attack` cases that prove the Meta and widget routes.
   - K2: 100 %, with `part-36.test.ts`. K4: passes with tenant `3610`–`3614` and platform `3610`.
2. `K3_STEP=TINB2S13 K5_STEP=TINB2S13 K6_STEP=TINB2S13 pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`:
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

Verify limit: this step's `pnpm verify` must finish within 900 s (`verify_timeout_s` of
`autobuild/plan.json`); never raise that or any other limit (a test's size, a timeout, a suite
limit). The report gives the duration of each new test file.

## Read

- `autobuild/CHAIN.md` "A track is finished when", "Browser suite at its limit"; `autobuild/SPEC.md` "KPIs of this track", "Must-close points handed over by TINB"
- `tools/accept/run.mjs` lines 1–30 (options); `tools/accept/suites.json` (the `verify` entry)

## Owns

- `docs/KPI_LOG.md` (lines), `autobuild/kpi.json` and `docs/acceptance/suites.json` (written by the measurements); small repairs of this track's tests; `docs/security/findings.json`, `findings.lock.json`, `docs/HUMAN_TODO.md` (open findings only)

## Do not change

- Every frozen file; `tools/accept/**`, `tools/kpi/**`, `tools/checks/**`, `tools/verify.mjs`, `playwright*.ts`, `e2e/**`; the attack and matrix tests; `packages/server/src/inbox/**`, `routes/inbox-hooks.ts`, `procedures/inbox.ts`, `packages/server/src/connectors/**`, `packages/records/src/**`, `packages/db/migrations/**`.

## Done when

- `pnpm verify` exits 0 in under 1,000 s (run it in the background; state the seconds)
- the `accept:run --only verify,test:e2e,… --strict` command of item 1 exits 0
- the five KINB tests pass with `INBOX_KPI=1`; `git diff --stat origin/main -- e2e` prints nothing
- `node tools/checks/frozen.mjs --reviewed` exits 0; every review report of item 6 exists
- the report has the readings of K1–K7, KINB1, KINB4–6, KINB13, the must-close lines, the requirement lines and the reuse list

## Out of scope

- The documents (TINB2S14); merging `main` (the closing of the track session).

This step has no review (`autobuild/plan.json`): it only re-runs the gates, and its checks prove
it. A repair here is a small test repair only; anything more is reported, not made.
