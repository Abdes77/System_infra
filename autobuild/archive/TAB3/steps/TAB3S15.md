# TAB3S15 · Acceptance

## Outcome

The track is measured on its final code: every KPI, the full `pnpm verify`, the checks a track must pass before it closes. This step measures and writes down what it read; it changes no code and no document but the generated ones. A missed target is written as missed. **The gate runs the same commands once more on the same code; its readings are the last ones in autobuild/kpi.json, and TAB3S16 copies those, not your report's.** Any code that changes from here on needs the required review again (`tab3-checks.mjs same-as-reviewed whole`).

## Read

- autobuild/steps/TAB3-common.md
- the last lines `KTB2-results:`, `KTB3:`, `KTB4:`, `KTB7:` to `KTB9:`, `K1:`, `K2:`, `Findings:`, `Flaky:`, `TAB2 file:` of autobuild/reports/TAB3S1{1,2,3,4a,4b}*.md

**What is measured here** is what this track or its merges can have changed. KTB 5 and KTB 10 (TAB7, TAB2) and what TAB2 adds to the acceptance list are not: no step of this track touches the arithmetic or the revenue, `tab2-files` shows it, and TAB2 measured them on its own final code (its readings are in autobuild/kpi.json).

## Owns

- docs/KPI_LOG.md, autobuild/kpi.json, docs/acceptance/*.json, the `- Security:` line of docs/BUILD_REPORT.md, each by its command

## Do not change

- packages/**, apps/**, tools/**, e2e/**, root configuration, any other document. A failure is reported (`STATUS: BLOCKED`) with its output, not repaired.

## Commands, in this order (each in the background when it takes over nine minutes)

1. `pg_ctlcluster 16 main start`; `runuser -u postgres -- vacuumdb --full --analyze -d erp_test`; `pnpm db:migrate` for the three targets.
2. `KTB_STEP=TAB3S15 node tools/kpi/experiments.mjs --only KTB7,KTB8,KTB9 --gate`, `… --only KTB7 --fault all`, `… --only KTB1,KTB2 --gate`, `… --only KTB2 --part results --gate` (about 8 minutes: this track's locks and gates lie beside TAB2's slices), `node tools/kpi/experiment-rules.mjs --only KTB6 --gate`. KTB 7 and KTB 8 run with stored figures, their default; their `Figures:` part of the reading goes into the report's lines.
3. `KTB_STEP=TAB3S15 node tools/kpi/experiments.mjs --only KTB3 --gate` (about 11 minutes), then `KTB_STEP=TAB3S15 node tools/kpi/experiments.mjs --only KTB4 --part ask --gate` (about 3 minutes; with less than 15 GB of free disk it seeds nothing and records that it was not measured, and why), each alone, with nothing beside it (the gate does not repeat these two, it reads their record in docs/acceptance/experiments.json). KTB 4 is measured here because this track moved the cache of open tests into kept.ts and made `experiments_open` anew (last reading on this branch 6.52 ms; the record holds the 8.68 ms TAB1 read on `main`; target 10).
   Then **the ticks** (TAB2S11 is in the tree: `KPIS.KTB4.parts` of tools/kpi/experiments.mjs holds `tick`): `KTB_STEP=TAB3S15 node tools/kpi/experiments.mjs --only KTB4 --part tick --gate`, alone, up to its own deadline of 5,400 s, because `returns`, `recheck` and `watch` of this track run in the same ticks as TAB2's steps. Its record has the key `KTB4-tick`, and the gate reads it. Last readings, in ms, target 2,000: TAB2's closing 1,748.97, this track 1,835.77 (TAB3S09c), the merge of `main` 6e466b920 1,870.13; the test server no longer waits for the disk (`fsync` and `synchronous_commit` off, tools/db/throwaway.mjs).
4. `pnpm kpi:k1 --gate`; `pnpm kpi:k2 --gate`; `pnpm kpi:k4 --gate` (this track adds migrations; K4 is measured by every track that does).
5. `node tools/checks/frozen.mjs --reviewed` (it reads the history: in a shallow clone it finds no merge commit, so when `git rev-parse --is-shallow-repository` says `true`, `git fetch --unshallow origin main` first); `node tools/checks/e2e-gate.mjs --reviewed`; `node tools/checks/findings.mjs --report --write`; `pnpm check:licences`; `pnpm accept:run --only check:selftest --strict`.
6. One full `pnpm verify` as TAB3-common.md says, last.

**Since 31 December 2026:** `main` ac70546eec is merged and the code is that of the whole run `TAB3S14b.review` (exit 0 in 6,183 s). The last reading of KTB4-tick is 1,813 ms of 2,000. Point 6: you do not start the full verify, write `Verify: runs` (TAB3-common.md); the clone is complete, so nothing has to be fetched. Commands that need the machine alone run one after the other; what is only reading or checking may run side by side.

## Done when

- `node autobuild/steps/tab3-checks.mjs reviewed guard`, `… reviewed whole` (both parts: TAB3S14a and S14b) and `… same-as-reviewed whole` exit 0
- every command above exits 0 (KTB 3 may miss its ratio, never add a statement; KTB 4 may miss its time: a miss is written as a miss with its figures, never measured again until it passes); `node autobuild/steps/tab3-checks.mjs reading TAB3S15 KTB3`, `… KTB4` and `… KTB4-tick` pass: the report's line starts with the value of the record and says `target met` or `target missed` (only `KTB4:` and `KTB4-tick:` may be `not measured`, with the reason of their record, and are then named under `Not verified:` too)
- `pnpm test:split packages/server/test/experiments packages/db/test/experiment-policy-tables.test.ts` passes
- `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing; `node autobuild/steps/tab3-checks.mjs tab2-files TAB3S15` passes: no step of this track changed a file of TAB2 without its line, and the report names those lines under `Settled details:`
- the report has `Verify: exit 0 in <n> s`, `Found:`, `KTB1:`, `KTB2:`, `KTB2-results:`, `KTB3:`, `KTB4:`, `KTB4-tick:`, `KTB7:`, `KTB8:`, `KTB9:`, `K1:`, `K2:`, `K4:`, `Not verified:`, `Deploy:` (every migration of this track, 4320 on, with what it adds; no variable, no start-up check; the feature key and every kind stay off, no real kind exists yet)

## Out of scope

- Any repair or text; KTB 5, KTB 10, K3 and the acceptance list; merging `main`, `pnpm test:e2e`, the archive (the track session, at closing).
