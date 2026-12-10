# TFX2S05 · Documents: the track's section in the build report, decisions, owed reviews, test rules

## Outcome

The documents say what track TFX2 repaired, what it measured, where it departed from its spec and
which Fable reviews are owed, in added lines only (`autobuild/CHAIN.md`, rule 4: other tracks'
lines are never rewritten), so the pull request and later builders can rely on them. This step
runs last even when a repair step blocked or the acceptance did not run: write from the reports
that exist, and say plainly which step blocked or did not run.

**1. `docs/BUILD_REPORT.md`:** the section `## Final build, track TFX2` at the very end, in the
shape of the section `## Final build, track TFX1`:

- one paragraph: which tests were flaky and where they were seen (`autobuild/SPEC.md`, "The
  tests"), with the exact files and cases found (the spec's "jobs.overview shape" is the `stats`
  case of `packages/db/test/queue-tables.test.ts`, checked together with the `jobs.overview` case
  of `packages/server-admin/test/jobs.test.ts`; the support sign-in audit case is in
  `packages/server/test/support/support-signin.test.ts`; the formula corpus case is in
  `packages/formula/test/corpus-browser.test.ts`); that each is repaired by its cause, reproduced
  on the old code first, without a longer timeout, a sleep, a retry, a skip or a weaker assertion;
  and whether anything visible in the app changed (only if a product bug was repaired: name it);
- the step table `| Step | Title | Status |`, TFX2S01 to TFX2S05 in the order of
  `autobuild/plan.json`, titles from it, status from the reports (`done`, or `blocked` / `not run`
  with one sentence why; this step is `done`);
- a table `| Test | Cause | Repair | 20 runs in a row under load |`, one row per report key
  (`no-record-data.test.ts`, `queue-tables.test.ts` stats, `jobs.test.ts` jobs.overview,
  `search.test.ts` beforeAll, `F-14-logo-only.test.ts`, `support-signin.test.ts` audit case,
  `corpus-browser.test.ts`); a test a step did not reproduce reads "not reproduced, not verified"
  with its 100-run command; the last column from the summary lines in `.tmp/tfx2-accept-*.log`
  (`cat .tmp/tfx2-accept-*.log`), or "not run" when a file is missing;
- a table `| Command | Result |` from the `Readings` of `autobuild/reports/TFX2S04.md` and the
  acceptance logs (verify, the browser suite with its count, the proofs, K1, K2, the report check),
  each with exit code and date; then one row per entry of `flaky_checks` of every TFX2 step in
  `autobuild/state.json` (`node -e 'const s=require("./autobuild/state.json").steps;for(const[k,v]of Object.entries(s))for(const c of v.flaky_checks||[])console.log(k,c)'`),
  whose Result cell names the step id, the check and the words "passed only on its rerun"; if
  TFX2S04 has such an entry, one more line says "KFX2.2 missed" (a check passing only on its rerun
  in the acceptance is not a pass); `node autobuild/steps/tfx2-proof.mjs flaky --report` checks it;
- a paragraph that starts `Not verified` (from TFX2S04's report);
- a paragraph that starts `Left to the chain session`: every item under "For the chain session"
  in the reports of TFX2S01 to TFX2S04 and their reviews; `packages/formula/test/generated.test.ts`
  (it also meets `limit_time` on the wall clock and was not changed); that the
  `autobuild/FINDINGS.md` lines of these tests can be marked repaired (by the chain session, not here).

In your tables the first cell is never a bare suite, KPI or requirement id (`verify`, `test:e2e`,
`K1`, `QFX2.1`): write the command or the words in full. The report check takes the first row that
starts with such an id.

**2. `docs/DECISIONS.md`:** at the very end, one line per departure from the spec, each starting
`- TFX2S05:`. At least: the jobs.overview shape case seen failing is in
`packages/db/test/queue-tables.test.ts` (the spec points at `packages/server-admin/test/jobs.test.ts`,
which was checked as well); the support sign-in audit case is
`packages/server/test/support/support-signin.test.ts` on the tenant host, so it moved from the
outline's TFX2S01 to TFX2S02, with the other two tests that build a CRM workspace (TFX2S02 ran at
high effort for that breadth); the formula corpus test is
`packages/formula/test/corpus-browser.test.ts`; the outline's acceptance step is split into
TFX2S04 (acceptance, whose long proofs run in its gate) and TFX2S05 (documents); the load of
the proofs is the whole vitest suite minus the file under proof, started as an explicit file list
because vitest's `--exclude` does not reach its projects, and a proof under load lasts until the
load finished a whole round; `packages/formula/test/generated.test.ts` was not repaired (name its
state); and, if TFX2S02 repaired a shared helper (`crmWorkspace`, `signInAs`, the fake inbox, the
template seed), the other test files that build two or more CRM workspaces in one hook (TFX2S02's
report lists them) as repaired through the helper but not proven one by one.

**3. `autobuild/FABLE_OWED.md`:** the build's one list of owed Fable reviews. Run
`node autobuild/steps/tfx2-proof.mjs sensitive`: for each step it lists (it changed tenant
isolation, sign-in or permissions code), add a row at the end of the table, in its shape:
`| TFX2 | <step> | independent review of <what changed> (done on Opus at high) | git log --oneline --grep '^<step>': <short ids> |`.
If it lists none, add nothing and say so in your report.

**4. `docs/HOWTO.md`:** only if a report of TFX2S01, TFX2S02 or TFX2S03 has the line
`Generalises: yes` (with or without a `- ` bullet): a new section at the very end, `## Write a test that runs beside the whole suite`,
with one rule line per such cause (for example, what a test may compare in a table other files
share), each ending with `(track TFX2)`.

**5. `docs/ARCHITECTURE.md`:** one added line at the end of the section that describes the code
concerned, for each repair that changed product code (`packages/*/src`, `tools/**` that is not a
test), saying what changed and why, ending with `(track TFX2)`; otherwise nothing.

**6. `docs/FORMULAS.md`:** only if TFX2S03's report asks for it: added lines about the evaluation
clock seam, where the document describes limits and the evaluation context, ending with
`(track TFX2)`; no line removed.

Rule 14 of `autobuild/RULES.md` does not come into play: no code is written.

## Read

- `autobuild/SPEC.md`; `autobuild/plan.json` (titles)
- `autobuild/reports/TFX2S01.md` to `TFX2S04.md` and the `.review.md` files that exist
- `.tmp/tfx2-accept-*.log` (the proofs, `accept-e2e`, `accept-k1`, `accept-k2`); `autobuild/state.json` (`flaky_checks`)
- `docs/BUILD_REPORT.md` from the line `## Final build, track TFX1` to its end (the shape)
- `autobuild/FABLE_OWED.md` (its last 10 lines); the last 5 lines of `docs/DECISIONS.md`

## Owns

- `docs/BUILD_REPORT.md` (the new section at the end only), `docs/DECISIONS.md` (lines at the end),
  `autobuild/FABLE_OWED.md` (rows at the end), `docs/HOWTO.md` (the new section, if any),
  `docs/ARCHITECTURE.md` and `docs/FORMULAS.md` (added lines, if any). This step's `owned` guard allows nothing else.

## Do not change

- Everything under `packages/`, `apps/`, `e2e/`, `templates/`, `tools/`; `docs/acceptance/**`;
  `docs/HUMAN_TODO.md`; `docs/RUNBOOK.md`; `autobuild/FINDINGS.md` (the chain session marks it);
  any line other tracks wrote in a shared document.

## Interfaces

- Consumes: the reports of TFX2S01 to TFX2S04 and the acceptance logs.
- Provides: the section the track's pull request is written from.

## Done when

- `pnpm verify` exits 0.
- The last `## ` heading of `docs/BUILD_REPORT.md` is `## Final build, track TFX2`, and the section
  names `TFX2S04`, the seven test files, `generated.test.ts`, "20 runs in a row", `Not verified`
  and `Left to the chain session` (the plan's check).
- The `- TFX2S05:` lines of `docs/DECISIONS.md` name `packages/db/test/queue-tables.test.ts`,
  `packages/server/test/support/support-signin.test.ts`,
  `packages/formula/test/corpus-browser.test.ts` and `packages/formula/test/generated.test.ts`.
- `node autobuild/steps/tfx2-proof.mjs owned TFX2S05 && node autobuild/steps/tfx2-proof.mjs sensitive --owed && node autobuild/steps/tfx2-proof.mjs flaky --report` exits 0.
- `docs/HOWTO.md` has an added line containing `TFX2` if a repair report says `Generalises: yes`.
- `git diff --numstat HEAD` shows 0 removed lines in every file you changed.
- `node tools/checks/report.mjs`, `node tools/checks/report.mjs --extras` and
  `node tools/checks/findings.mjs --report` exit 0.

## Out of scope

- Any repair or new measurement; `autobuild/FINDINGS.md`; the pull request (the track session's).
