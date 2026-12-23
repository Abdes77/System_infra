# TKNWS12b · Acceptance (replaces TKNWS12)

TKNWS12 ran every suite and reading of this brief and all passed (its report is in
`autobuild/failed/TKNWS12.patch` with its KPI_LOG rows and readings). It was blocked only because two of
its checks compared the branch with a moving `origin/main`: main merged T09B (new files under
`packages/blocks`) after this track last merged main, so `git diff --stat origin/main -- … packages/blocks …`
listed main's own files although this track adds no screen or block. Those two checks now compare with the
merge base (`git diff --stat $(git merge-base HEAD origin/main) -- …`), which is what they meant.

First run `git apply --3way autobuild/failed/TKNWS12.patch` (keep its `docs/KPI_LOG.md` rows and readings
where they are still true), then do this brief in full again: every command below must be run again here and
its output recorded. Wherever the brief says `git diff --stat origin/main`, use
`git diff --stat $(git merge-base HEAD origin/main)`. Wherever it says TKNWS12, the report is
`autobuild/reports/TKNWS12b.md`.


## Outcome

The track meets "A track is finished when" of `autobuild/CHAIN.md` and every KPI of
`autobuild/SPEC.md` on this branch, and the readings are recorded. Run, and record:

1. `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,egress:attacks,kpi:k1,kpi:k2,kpi:k4 --strict`
   (long: run it in the background and wait). K1: 0 leaks, with the three knowledge tables, the
   ten `knowledge.*` procedures and the two jobs `knowledge.crawl` and `knowledge.extract`
   covered (quote the `detail` line). K4: passes with tenant `3700` to `3702`.
2. `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`: not worse than `main` (a K3 reading
   without a ready record index is "not measured", never a reading).
3. The track's KPIs, one file at a time: `pnpm test packages/server/test/knowledge/crawl.test.ts`
   (KK1), `extract.test.ts` (KK2), `KNOWLEDGE_KPI=1 pnpm test packages/server/test/knowledge/retrieve.test.ts`
   (KK3 with its timing target; quote the printed share and p95).
4. `git diff --stat $(git merge-base HEAD origin/main) -- e2e` is empty (no browser test added; the 2,100 s cap untouched)
   and `git diff --stat $(git merge-base HEAD origin/main) -- e2e apps packages/blocks packages/blocks-staff packages/ui
   packages/builder` is empty (no screen, block or page).
5. `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/findings.mjs --schema` exit 0;
   no finding of the track open at high.
6. Each independent review happened: `autobuild/reports/TKNWS03.review.md`, `TKNWS05.review.md`,
   `TKNWS09.review.md`, `TKNWS10.review.md` and `TKNWS11.review.md` exist and are not empty, and
   `autobuild/FABLE_OWED.md` has the rows `| TKNW | TKNWS03 |`, `TKNWS05`, `TKNWS09`, `TKNWS11` and
   `TKNWS11 (review)` (and `TKNWS10` when its review reported a repair it judged). A missing row whose review report
   exists: add the row in the table's format (step, what Fable was to do, the report path).
7. Each requirement Q37.1 to Q37.10 of `autobuild/SPEC.md`: one line in the report naming the
   test or file that proves it.
8. `pnpm verify`'s duration on this branch (the log of item 1's `verify` suite) next to `main`'s
   last reading in `docs/KPI_LOG.md` if there is one; a rise of more than 30 s is reported under
   `For the chain session:` (TVSP owns the verify time).

Write each reading, with target and verdict, as rows of `docs/KPI_LOG.md` (added lines only). A
missed KPI target is reported, not hidden, and does not stop the documents step. A failure caused
by this track's crawl, gate use, extraction, procedure or migration code is not repaired here
(those paths are protected for this step): record it as an open finding in
`docs/security/findings.json` with its `docs/HUMAN_TODO.md` item when it is a security defect,
and report the step as not done. Other repairs (a flaky wait in a test of this track) are made
with a test and named in the report.

## Read

- `autobuild/CHAIN.md` "A track is finished when"; `autobuild/SPEC.md` "Requirements", "KPIs of this track"
- `tools/accept/run.mjs` lines 1–30 (options)

## Owns

- `docs/KPI_LOG.md` (lines); `autobuild/kpi.json` (written by the measurements); small repairs of
  this track's tests under `packages/server/test/knowledge/**`; `autobuild/FABLE_OWED.md` (a
  missing row only); `docs/security/findings.json`, `findings.lock.json`, `docs/HUMAN_TODO.md`
  (open findings only)

## Do not change

- Every frozen file; `tools/accept/**`, `tools/kpi/**`, `tools/checks/**`, `playwright*.ts`,
  `e2e/**`; `packages/server/test/isolation/knowledge.test.ts`; `packages/knowledge/**`,
  `packages/server/src/knowledge/**`, `packages/server/src/procedures/knowledge.ts`,
  `packages/api-contract/src/contract/knowledge.ts`, `packages/egress/src/**`,
  `packages/db/migrations/**`.

## Done when

- `pnpm verify` exits 0 (run it in the background)
- the strict `pnpm accept:run` of item 1 exits 0, and the run of item 2 exits 0
- KK1, KK2 and KK3 (with `KNOWLEDGE_KPI=1`) tests pass; both `git diff --stat` of item 4 print nothing
- `node tools/checks/frozen.mjs --reviewed` exits 0; every review report and `FABLE_OWED.md` row of item 6 exists
- the report has the readings of K1–K7 and KK1–KK3, the verify duration, and the requirement lines

## For the reviewer

Check that every reading in the report and in `docs/KPI_LOG.md` matches a command's real output,
that no missed target is described as met, and that no test was loosened to pass. Flag as MUST
any duplicate of code that already exists on main introduced by a repair here (builder rule 15).

## Out of scope

- The documents (TKNWS13b); merging `main` (the closing of the track session).
