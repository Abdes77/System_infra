# TINB3S11 · Acceptance run of the track

## Outcome

The track meets "A track is finished when" of `autobuild/CHAIN.md` and every KPI of
`autobuild/SPEC.md` on this branch, and the readings are recorded. Run, and record:

1. `K4_STEP=TINB3S11 pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`
   (long: run it in the background and wait). K1: 0 leaks; `tenant tables covered n of n` with
   `inbox_ai_turns`; the six new procedures (`inbox.ai.settings.get`, `.set`,
   `inbox.conversations.takeOver`, `.release`, `inbox.messages.approveDraft`, `.discardDraft`) and
   the job `inbox.reply` covered (1 table, 6 procedures, 1 job more than `main`). K2: 100 % with
   `part-36.test.ts`. K4: passes with tenant `3620` and `3621`.
2. `K3_STEP=TINB3S11 K5_STEP=TINB3S11 K6_STEP=TINB3S11 pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`:
   not worse than `main` (a K3 reading without a ready record index is "not measured", never a
   reading).
3. The track's KPIs, full form, one at a time: `INBOX_KPI=1 pnpm test
   packages/server/test/inbox/ai/takeover.test.ts` (KINB7: the full 200 races and its printed seed, 0 AI replies after the
   member's), `pnpm test packages/server/test/inbox/ai/guard.test.ts` (KINB8: every blocked case
   blocked, 0 allowed cases blocked), `INBOX_KPI=1 pnpm test packages/server/test/inbox/ai/kpi.test.ts`
   (KINB9: p95 at most 8 s, debounce included).
4. `git diff --stat origin/main -- e2e` is empty (no browser test added; rule 16 and the 2,100 s cap).
5. `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/findings.mjs --schema` exit 0;
   no finding of the track open at high.
6. Each independent review happened: `autobuild/reports/<id>.review.md` exists and is not empty for
   TINB3S01, TINB3S06, TINB3S07, TINB3S08, TINB3S09 and TINB3S10, and `autobuild/FABLE_OWED.md` has
   a `| TINB3 | <id> |` row for each of them. A missing row may be added here only where that review
   report exists and is not empty; a missing review report is reported, never written.
7. Each requirement of `autobuild/SPEC.md` (QINB.40 to QINB.53): one line in the report naming the
   test or file that proves it.
8. The time of `pnpm verify` on this branch against the 900 s limit of the plan: read it from the
   gate's log or run `time pnpm verify` once; name the new test files that take longest.

Write each reading, with target and verdict, as rows of `docs/KPI_LOG.md` (added lines only). A
missed KPI target is reported, not hidden, and does not stop the documents step. A failure caused
by this track's isolation, permission, takeover or migration code is **not** repaired here (those
paths are protected for this step): record it as an open finding in `docs/security/findings.json`
with its `docs/HUMAN_TODO.md` item and report the step as not done. Other repairs (a flaky wait in a
test of this track) are made with a test.

## Read

- `autobuild/CHAIN.md` "A track is finished when"; `autobuild/SPEC.md` "Requirements", "KPIs of this track"
- `tools/accept/run.mjs` lines 1–30 (options)

## Owns

- `docs/KPI_LOG.md` (lines); `autobuild/kpi.json` (written by the measurements); `autobuild/FABLE_OWED.md` (item 6 only); small repairs of
  this track's tests; `docs/security/findings.json`, `findings.lock.json`, `docs/HUMAN_TODO.md` (open findings only)

## Do not change

- Every frozen file; `tools/accept/**`, `tools/kpi/**`, `tools/checks/**`, `playwright*.ts`,
  `e2e/**`; the attack, injection and matrix tests of TINB3S09 and TINB3S10;
  `packages/server/src/inbox/**`, `packages/server/src/procedures/inbox.ts`,
  `packages/server/src/adapters/model.ts`, `packages/server/src/ai-limit.ts`, `packages/db/migrations/**`.

## Interfaces

- Reuse before port (rule 15): nothing is built here; a repair that would add code another part of
  main already has is a finding for the chain session, not a new copy.

## Done when

- `pnpm verify` exits 0 (run it in the background)
- the command of item 1 exits 0
- the command of item 2 exits 0, each reading not worse than `main`
- the three KPI tests of item 3 pass; `git diff --stat origin/main -- e2e` prints nothing
- `node tools/checks/frozen.mjs --reviewed` exits 0; every review report and FABLE_OWED row of item 6 exists
- the report has the readings of K1–K7, KINB7–KINB9, the verify time, and the requirement lines

## Out of scope

- The documents (TINB3S12); merging `main` (the closing of the track session).
