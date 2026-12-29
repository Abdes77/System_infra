# TIMPV1S09a · Acceptance: the live test file, the readings and the acceptance commands

## Gate note (chain C, differences 5 and 8)

The gate runs the step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint` and
`--only check`. It asks for proof of one full `pnpm verify` (about 1,150 to 1,370 s here):

- Run it **once, last**, in the background, after everything else passes (`pg_ctlcluster 16 main start`
  first). Run it again only if a file changed after it. A failing test is not `exit 0`.
- Right after it ends: `cp .tmp/verify/vitest.json .tmp/timpv1-verify-TIMPV1S09a.json`. The gate reads the
  copy: no failed test, and a passing entry for `packages/server/test/intake/sources/pipedrive.test.ts`.
- Write `Verify: exit 0 in <s> s` at the start of a line of your report, with the file and test counts.
- One known failure is not this track's: `packages/server/test/limits/import-start.test.ts` can fail 9 of 9
  with 404 on a new database (chain B's pull request 103 repairs it). Never repair, change or skip it. If it
  is the **only** failing file, write the true exit code instead, exactly
  `Verify: exit <code> in <s> s, only packages/server/test/limits/import-start.test.ts failed`; the gate
  accepts that line when the copy agrees, and never `exit 0` beside a failure.
- If only test files outside this track fail, run those files alone. If they pass, run the full verify once
  more and name both runs in the report. The gate still wants a clean copy, or the known failure alone.
- **Reviewer:** no change, no full run. A change only under `packages/server/src/intake/sources` or
  `packages/server/test/intake/sources`: the step's tests and the three `--only` phases. A change to
  `call.ts`, `connectors/types`, features.ts, the catalogs, `registry.test.ts` or `oauth-fake.ts`: a new full
  run, with a new copy and a new line in the step's report.
- This machine is slow and tests outside the track fail under load: run the full verify alone, as
  `taskset -c 0-2 pnpm verify` (same tests, same limits), on a fresh `erp_test` when it is above 300 MB (drop it,
  `pnpm db:setup`, `pnpm db:migrate --target test`, `--target split`). A test that fails now and then is named in
  the report as a finding, with its file and words, never retried until green.
- Leave no vitest or verify process running that you started.

The suite `verify` of `pnpm accept:run` is not used: it stops at 1,000 s and the run needs more on this
machine, with every test passing (`docs/DECISIONS.md`, T14US08, did the same). The proof above and the three
`--only` phases stand in its place. This departs from the spec's outline: write the decision line
`- TIMPV1S09a:` that says so, and that the full `pnpm verify` is run again at the track's closing, after `main`
is merged, where only a true exit 0 counts. No limit is raised.

## Outcome

The finished track is measured once more, every acceptance command passes, and the live test exists, skipped.
You change no product code; a failure that needs code is `STATUS: BLOCKED` with the evidence.

The spec (`autobuild/SPEC.md`) and design section 4 are extended by the lines V1 to V11 of
`docs/design/part-40-sources-review.md`, section 1. Where they differ, the V line wins. Your report has
a table with one row per V line this step carries: `| V1 | where it is, and the test that proves it |`.
The V lines were proved by S02 to S08; your report needs no table.

## Read

- autobuild/SPEC.md (Q40.211, the KPIs); docs/design/part-40-sources.md section 7.1
- autobuild/reports/TIMPV1S06.md, S07a.md and S08.md, with S08.review.md
- packages/server/src/intake/sources/define.ts, pipedrive.ts; packages/server/src/connectors/types/pipedrive.ts
- packages/server/test/live/schedule-calendly.live.test.ts (the pattern); .env.example near
  `CALENDLY_LIVE_TOKEN`; the head and the last rows of docs/KPI_LOG.md

## Owns

- packages/server/test/live/intake-pipedrive.live.test.ts (new); in .env.example `INTAKE_PIPEDRIVE_TOKEN=` with a
  comment line
- docs/KPI_LOG.md: one row each for KIMP20, KIMP21, KIMP22 (the commands add K1, K2, K6 themselves)
- docs/DECISIONS.md: `- TIMPV1S09a:` lines in the track's section
- written by the commands: docs/acceptance/suites.json, autobuild/kpi.json

## Do not change

All product code, all other tests, tools and other documents (protected). The documents are S10's.

## Interfaces

The live test reads the lists, one page of each object, the users and the pipelines through the real gate,
prints counts only and never a value, and is skipped without `INTAKE_PIPEDRIVE_TOKEN`. Its head and the comment
in .env.example say that **it must not be run before Pipedrive's terms are answered** (docs/HUMAN_TODO.md,
written by S10). Do not run it with a token, and do not ask for one.

## Done when

Each command is run by you too, one at a time, the long ones in the background, with its result in the report:

- `env -u INTAKE_PIPEDRIVE_TOKEN pnpm test:live intake-pipedrive` is skipped and exits 0
- `pnpm test packages/server/test/intake/sources` passes, and S07's slow test with `ERP_SLOW_TESTS=1`
- the three KIMP rows are in docs/KPI_LOG.md, with the figures of `.tmp/intake-sources/pipedrive.json` after that run
- `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` exits 0
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0
- `pnpm kpi:k6 --gate` exits 0; the report compares the reading with
  `git show $(git merge-base origin/main HEAD):autobuild/kpi.json` and says "not worse" or the difference
- the decision line on the suite `verify` is written
- the three `--only` phases exit 0; last, one full `pnpm verify` as in the gate note

## Out of scope

Documents (S10). `pnpm test:e2e`, the merge of `main` and the message to the chain session: the closing.
