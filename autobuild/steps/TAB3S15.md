# TAB3S15 · Acceptance

## Outcome

The track is measured on its final code: every KPI, the full `pnpm verify`, the checks a track must pass before it closes. This step measures and writes down what it read; it changes no code and no document but the generated ones. A missed target is written as missed. **The gate runs the same commands once more on the same code; its readings are the last ones in autobuild/kpi.json, and TAB3S16 copies those, not your report's.** Any code that changes from here on needs the required review again (`tab3-checks.mjs same-as-reviewed whole`).

## Read

- autobuild/steps/TAB3-common.md
- the last lines `KTB3:`, `KTB4:`, `KTB7:` to `KTB9:`, `K1:`, `K2:`, `Findings:`, `Flaky:` of autobuild/reports/TAB3S1{1,2,3,4}*.md

## Owns

- docs/KPI_LOG.md, autobuild/kpi.json, docs/acceptance/*.json, the `- Security:` line of docs/BUILD_REPORT.md, each by its command

## Do not change

- packages/**, apps/**, tools/**, e2e/**, root configuration, any other document. A failure is reported (`STATUS: BLOCKED`) with its output, not repaired.

## Commands, in this order (each in the background when it takes over nine minutes)

1. `pg_ctlcluster 16 main start`; `runuser -u postgres -- vacuumdb --full --analyze -d erp_test`; `pnpm db:migrate` for the three targets.
2. `KTB_STEP=TAB3S15 node tools/kpi/experiments.mjs --only KTB7,KTB8,KTB9 --gate`, `… --only KTB7 --fault all`, `… --only KTB1,KTB2 --gate`, `node tools/kpi/experiment-rules.mjs --only KTB6 --gate`.
3. `KTB_STEP=TAB3S15 node tools/kpi/experiments.mjs --only KTB3 --gate` (about 11 minutes), then `KTB_STEP=TAB3S15 node tools/kpi/experiments.mjs --only KTB4 --part ask --gate` (about 3 minutes; with less than 15 GB of free disk it seeds nothing and records that it was not measured, and why), each alone, with nothing beside it (the gate does not repeat these two, it reads their record in docs/acceptance/experiments.json). KTB 4 is measured here because this track moved the cache of open tests into kept.ts and made `experiments_open` anew; before TAB1S12b its `fresh` part missed the 10 ms, so this step needs that merge.
4. `pnpm kpi:k1 --gate`; `pnpm kpi:k2 --gate`; `pnpm kpi:k4 --gate` (this track adds migrations; K4 is measured by every track that does).
5. `node tools/checks/frozen.mjs --reviewed`; `node tools/checks/e2e-gate.mjs --reviewed`; `node tools/checks/findings.mjs --report --write`; `pnpm check:licences`; `pnpm accept:run --only check:selftest --strict`.
6. One full `pnpm verify` as TAB3-common.md says, last.

When the figures of TAB2 are in the tree, run point 2 once more with `--figures stored`. When they are not, write in the line `Not verified:` that KTB 7 and KTB 8 were measured with given verdicts, and that whichever of TAB2 and TAB3 merges second runs them with real figures.

## Done when

- `node autobuild/steps/tab3-checks.mjs reviewed guard`, `… reviewed whole` and `… same-as-reviewed whole` exit 0
- every command above exits 0 (KTB 3 may miss its ratio, never add a statement; KTB 4 may miss its time: a miss is written as a miss with its figures, never measured again until it passes); `node autobuild/steps/tab3-checks.mjs reading TAB3S15 KTB3` and `… KTB4` pass: the report's line starts with the value of the record and says `target met` or `target missed` (only KTB 4 may be `KTB4: not measured`, with the reason of its record, and is then named under `Not verified:` too)
- `pnpm test:split packages/server/test/experiments packages/db/test/experiment-policy-tables.test.ts` passes
- `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing, and no file of TAB2's list (TAB3-common.md) was changed by a commit of this track
- the report has `Verify: exit 0 in <n> s`, `Found:`, `KTB3:`, `KTB4:`, `KTB7:`, `KTB8:`, `KTB9:`, `K1:`, `K2:`, `K4:`, `Not verified:`, `Deploy:` (every migration with what it adds; no variable, no start-up check; the feature key and every kind stay off, no real kind exists yet)

## Out of scope

- Any repair or text; merging `main`, `pnpm test:e2e`, the archive (the track session, at closing).
