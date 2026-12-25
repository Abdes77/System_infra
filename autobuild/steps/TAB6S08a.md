# TAB6S08a · Acceptance: every KPI, and one full `pnpm verify` on the final code

## Outcome

The track is measured on its final code. This step reads and writes down; it changes no code. **KTB13, KB3 (`kpi:billing`), K1 or K2 missed ends the step as `STATUS: BLOCKED`** with the figures: a mail was wrong or lost, or something leaked, and the plan then gets a repair step. K4, a measure of speed, is written down with its figures, met or missed, and stops nothing.

## Read

- `node autobuild/steps/tab6-needs.mjs tree` must exit 0 first
- autobuild/steps/TAB6-common.md ("One full `pnpm verify`"); of autobuild/reports/TAB6S*.md the lines `Deploy:`, `KTB13:`, `KB3:`, `K1:`, `Found:`, `Not verified:` (with grep)

## Owns

- docs/KPI_LOG.md, autobuild/kpi.json, docs/acceptance/*.json, each by its command

## Do not change

- packages/**, apps/**, tools/**, e2e/**, any other document. A failure is reported (`STATUS: BLOCKED`, with its output), not repaired.

## Commands, in this order, nothing beside them where a time is measured

1. `pg_ctlcluster 16 main start`; `pnpm db:migrate` for the three targets.
2. `KTB_STEP=TAB6S08a node tools/kpi/experiments.mjs --only KTB13 --gate`, then `--only KTB13 --fault all`.
3. `pnpm kpi:billing --gate` (KB3 "as before": the newest reading of `main` in docs/KPI_LOG.md), `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` (this track adds staff procedures), `pnpm kpi:k4` **without `--gate`** (it adds a migration): a reading must be there.
4. `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, `node tools/checks/findings.mjs --report`, `pnpm check:licences` (these read files only and may run side by side).
5. `pnpm accept:run --only test:a11y --strict` (377 s when last recorded) and `pnpm test:e2e e2e/admin/text-tests.spec.ts e2e/nonpayment.spec.ts`. The whole browser suite is run by the track session at closing.
6. One full `pnpm verify`, last, alone, to its end, as TAB6-common.md says. It holds "Mails without a test before and after this track: byte for byte the same" (text-cases, text-stories): say so in the line `Mails:`. The gate checks the record of this run and does not run it again. A failure of a test: alone once more, `Flaky:`, else BLOCKED.

## Done when

- every command above exits 0; for K4 the report says met or missed with the figures
- `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing
- `pnpm test:split packages/db/test/text-tables.test.ts packages/server-admin/test/experiments/texts.test.ts` passes
- the report has `Verify:`, `Mails:`, `KTB13:`, `KB3:`, `K1:`, `K2:`, `K4:`, `A11y:`, `Not verified:` and `Deploy:` (migration 4350 with what it adds; no variable, no start-up check; the kind `text` acts only when staff start a test and only for companies with the feature `experiments.core`, which is off)

## Out of scope

- Repairs, documents (TAB6S08b), merging `main`, the archive (the track session, at closing).
