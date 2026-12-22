# TEVLS06 · Acceptance: accept:run of the track, KE1, KE2, browser suite untouched

## Outcome

The track meets "A track is finished when" of `autobuild/CHAIN.md` and every KPI of
`autobuild/SPEC.md` on this branch, and the readings are recorded. The global `pnpm verify` is not
run separately for this step (`skip_verify`): item 1 runs it. Run, and record:

1. `pnpm accept:run --only verify,test:e2e,check:selftest --strict` (long: run it in the background
   and wait; it writes `docs/acceptance/suites.json`).
2. KE1: time the whole `pnpm test packages/ai-evals` (spec Q37.108: the full stand-in suite in under
   30 s): `s=$(date +%s); pnpm test packages/ai-evals; echo $(( $(date +%s) - s ))`. Write the
   seconds, the test count, and the duration `test/suite.test.ts` asserts for its 20 scenarios.
3. KE2: `pnpm test packages/ai-evals/test/baseline.test.ts` — an equal run passes (exit 0), a run
   worse beyond tolerance fails with exit code 1 (from `decideVerdict` and from `pnpm ai-evals compare`).
4. Browser suite (KEB): `git diff --stat $(git merge-base origin/main HEAD) -- e2e` prints nothing
   (0 new tests; compared with the point the branch left `main`, since other tracks merge into it).
5. Each review happened: `autobuild/reports/<id>.review.md` exists and is not empty for TEVLS01,
   01b, 02, 03, 03b, 04, 04b, 04c and 05, all on Opus (none on Fable; nothing is owed to Fable for
   this track: write that in the report).
6. `node tools/checks/findings.mjs --schema` exits 0; no finding of this track open at high.
7. Each requirement of `autobuild/SPEC.md` (Q37.100 to Q37.108): one line in the report naming the
   test or file that proves it.

Write each reading (KE1, KE2, KEB) as a row of the table in `docs/KPI_LOG.md` (added lines only),
in its columns `| Date | Step | KPI | Reading | Note |`: the KPI id goes in the **third** column
(`node tools/checks/kpi-log.mjs <id>` reads that column), the step is `TEVLS06`, the note holds the
target and the verdict. `autobuild/kpi.json` is not written for these track KPIs (no measurement
command writes them). A missed target is reported, not hidden, and does not stop the documents
step. A failure in `packages/ai-evals/src` or `packages/server/src` is **not** repaired here (the
code is protected for this step): record it as an open finding in `docs/security/findings.json`
with its `docs/HUMAN_TODO.md` item and report the step as not done. A flaky wait in a test of this
track (other than the KE1 and KE2 tests) may be repaired, with the reason in the report.

For the reviewer of this step: compare the report's readings with `docs/acceptance/suites.json`,
`docs/KPI_LOG.md` and the commands' output in the report; do not run `accept:run` again (the gate
repeats it).

This step does not touch tenant isolation, sign-in or permissions, adds no browser test and makes
no live model call (no key exists; `docs/ACCOUNTS.md` lists none for a model provider).

## Read

- `autobuild/CHAIN.md` "A track is finished when"; `autobuild/SPEC.md` "Requirements", "KPIs of this track"
- `tools/accept/run.mjs` lines 1–30 (options); the first 10 lines of `docs/KPI_LOG.md` (row format)

## Owns

- `docs/KPI_LOG.md` (lines); `docs/acceptance/suites.json` (written by `accept:run`); small repairs
  of this track's tests other than the KE1 and KE2 tests; `docs/security/findings.json`,
  `findings.lock.json`, `docs/HUMAN_TODO.md` (open findings only)

## Do not change

- `packages/ai-evals/src/**`, `packages/server/src/**`, `packages/ai-evals/test/suite.test.ts`,
  `test/baseline.test.ts` (the KPI proofs), `tools/accept/**`, `tools/kpi/**`, `tools/checks/**`,
  every frozen file, `e2e/**`, `playwright*.ts`.

## Done when

- `pnpm accept:run --only verify,test:e2e,check:selftest --strict` exits 0
- the timed `pnpm test packages/ai-evals` passes in at most 30 s; `pnpm test packages/ai-evals/test/baseline.test.ts` passes
- `git diff --stat $(git merge-base origin/main HEAD) -- e2e` prints nothing
- `node tools/checks/kpi-log.mjs KE1`, `… KE2`, `… KEB` exit 0
- the nine review reports of item 5 exist; `node tools/checks/findings.mjs --schema` exits 0
- the report has the readings of items 1 to 4 and the requirement lines of item 7

## Out of scope

- The documents (TEVLS07); merging `main` (the closing of the track session).
