STATUS: DONE

# TAB1S13: acceptance and documents

No code changed. KTB 4 is missed and is written as missed everywhere.

Verify: exit 0 in 1655 s
KTB1: 0 of 1,000,000 units changed, 0 of 10,000 through the database, 0 of 1,000 splits fail at 0.001; target met; measured in this step, seed 729541466
KTB2: 0 lost, 0 doubled, 0 with two versions in 1,000 histories (298 with a kill inside a call); target met; measured in this step
KTB3: 1.0171 times (list 1.0170, home page 1.0162), target met; 208 statements in both states; reading of TAB1S12b, valid because no code changed since
KTB4: 10.61 ms at p95 with a fresh list (3.21 ms with the kept list, 24.42 ms before the repair), target missed; the limit is 10 ms; reading of TAB1S12b
K1: 0 leaks (2590 cases, 0 failed; 99 of 99 tables, 225 of 225 procedures, 50 of 50 jobs); see Flaky for the run before it
K2: 100% (13003 of 13003)
K4: 0 failed of 5103 requests; 1531 job events, 0 lost, 0 twice
Deploy: migrations 4300 to 4303 (and later ones of this track: 4304, 4305) add tables, functions and one staff permission; no variable, no start-up check; the feature key experiments.core is off, so no tenant job runs
Not verified: no real kind has used the engine; `pnpm test:e2e` and the merge of `main` are done at closing; KTB 4 is missed (TAB1-F1); a visitor and the person it becomes, noted at the very same moment, can both count; KTB 4 was read on a warm database; staff audit rows written before TAB1S11 keep a test's words; no deadlock of the start's lock order was looked for; the suites whose limits TAB1S10 lowered in its first attempt were not timed again; TAB3's `kept.ts` was not tried with the fresh-read cases

## Done when

1. Full verify and the KPI commands.
   - `bash autobuild/steps/tab1-verify.sh start TAB1S13`, then `wait`: `VERIFY-END exit 0 in 1655 s`.
   - `node tools/kpi/experiments.mjs --only KTB1,KTB2 --gate`: exit 0 in 162 s.
   - `pnpm kpi:k1 --gate`: exit 1 in 213 s the first time, exit 0 in 240 s the last time.
   - `pnpm kpi:k2 --gate`: exit 0 in 62 s. `pnpm kpi:k4 --gate`: exit 0 in 199 s.
   - `node autobuild/steps/tab1-checks.mjs reading TAB1S13 KTB3` (and `KTB4`), before this report existed: the only complaint was the missing report line, which is above.
   - `docs/KPI_LOG.md` has rows for KTB1 to KTB4 (and new ones for K1, K2, K4).
2. `node tools/checks/frozen.mjs --reviewed`: `frozen ok: 53 frozen files match the manifest and are reviewed`, exit 0. `node tools/checks/e2e-gate.mjs --reviewed`: `e2e-gate ok: 0 recorded exceptions are reviewed`, exit 0.
   - `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`: pass 40.7 s, 1.2 s, 0 s; exit 0. These are this step's own readings in `docs/acceptance/suites.json`.
   - `node tools/checks/findings.mjs --report`: ok. `pnpm check:licences`: `licences ok: 810 packages`.
3. Documents: `git diff --numstat` shows added lines only (ARCHITECTURE 81/0, BUILD_REPORT 59/0, HOWTO 35/0, DECISIONS 17/0, KPI_LOG 5/0, UI_DEFERRED 7/0, FINDINGS 3/0). `node tools/verify.mjs --only check`: ok. The HOWTO example was run with `tsx` (it registers `demo.greeting`) and type-checked with `tsc`, both in `.tmp`, removed afterwards.
4. `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing; no file of the branch is under `packages/experiment-rules`.

Flaky: `pnpm kpi:k1 --gate`, the first run had 1 failed case of 2590. Its name is not known, because the command removes the report of the run. A direct run of `packages/server/test/isolation` (2590 cases, 0 failed) and a second gate run (0 failed) followed on the same code.

Rule 14: nothing generic (documents and measurements); no search, nothing copied.

Settled details:
- The "database's clock" line of the brief's decision list was not written again: the TAB1S07 line says it.
- KTB1, KTB2 and K4 rows carry the tools' default step names (`TAB1S10`, `S083`); they are this step's runs, dated 2026-12-24.

For later steps: see "For the chain session".

Deviations:
- The brief lists "`docs/contracts/tenancy.md` unchanged" as a decision. That is not so: TAB1S08c added four rows to section 3 (no clause changed). The decision line says what the code shows.
- The brief's deploy line names 4300 to 4303; 4304 and 4305 are added in brackets.

Skipped: none.

Findings: TAB1-F1 (KTB 4), TAB1-F2 (no index for the staff-read lookup), TAB1-F3 (a test with failed index writes stays open while its tenant lacks the feature) added to `autobuild/FINDINGS.md`.

Screen: the two rows (Tests; Off switch) are in `autobuild/UI_DEFERRED.md`, "Track TAB1".

For the chain session:
- KTB 4 is missed (10.61 ms, limit 10); the next idea needs `packages/db/src/platform-api.ts` (TAB1-F1, TAB1S12b report).
- TAB3: both gates refuse every real kind until its limits are in; nothing asks `experiment_off` yet, so the guard must.
- TAB3: only `arm.ts` imports `units.ts`; await the visitor's note before noting the person; refuse a challenger by a list whose `readAt` is older than 10 s; go on with `stored` from `noteTenantUnits`.
- TAB3: `hasApply` answers false, `waived_by`/`waived_rev` are not written, `returnWanted` is null; undo a watched apply in `closeTest` (`close.ts`).
- TAB2, TAB3: a tick step is one file and one line in `PLATFORM_TICK_STEPS` or `TENANT_TICK_STEPS`; `tenantWork` decides whether a tenant's steps run.
- TAB3: move `FactValue`, `Facts`, `LimitSpec` from `kinds.ts` to the import of TAB7's package; a new column of `experiments_open` makes KTB 4 slower.
- TAB5: add its signup and billing files to the list in `tools/checks/experiments-imports.mjs`; never a page's procedure.
- TAB7: the three limit types stand word for word in `packages/server/src/experiments/kinds.ts`; this track created nothing under `packages/experiment-rules`.
- Migrations 4306 to 4309 are free.
