STATUS: DONE

# TAS1S14: after TAS8, acceptance

Precondition: `git merge-base --is-ancestor cac16ad20 HEAD` holds, and `decide.ts`, `run.ts`, `card.ts`, `permit-forms.ts` and `takeCovered` are there. The gate's commands (full `pnpm verify`, browser suite, frozen checks, KPIs with `--gate`) were not run by this step, as the brief says.

Before (branch start): K3 86.5 ms list p95 and 912.9 ms total (2026-12-24), K5 7.17 s signup and 1.27 s provisioning (2026-12-24), K6 139.4 ms navigation p95 and 319.4 kB shell (2026-12-24), K7 100 % of 69 fixture cases (2026-12-23)

K3 now (2026-12-31, step TAS1S14, measured before the merges of main `2efc83bb8` and `76bcacd23a`): 45.4 ms list p95 and 749.2 ms grouped total, 2,000,000 records, target met. The last three readings before the branch were 60.4, 59.5 and 86.5 ms list p95 (total 856.9, 810.1, 912.9 ms). Now is below that spread on both figures: not worse.
"Branch start" is the parent of the track's first commit `8d49ad245b` (2026-12-24T23:16Z); each figure is the last dated row of that file.

Deploy: (1) `pnpm db:migrate` with `4610_assistant_turns`, `4611_ai_proposals_actions`, `4612_ai_proposals_turn_key_idx` (the unique index, built without blocking, outside a transaction, in its own file), `4613_ai_proposals_validate` (validates the checks without blocking reads or writes, in its own file), all tenant migrations, no online step; (2) then the new build. No new variable to set (`.env.example` gained only `AI_EVAL_TENTH`, for `pnpm kpi:ai`'s own test run, left empty). Feature keys stay off. The worker has a new job, `assistant.turns.expire` (daily, and one for a turn that proposed something). An old server works with the new tables: TAS1S01b's K4 reading, 0 failed of 5,105 requests, with 4610 to 4613 applied under load while the build of main (`b069e2035d6d`) was serving.

Deleted files: none
(`git diff --diff-filter=D --name-only $(git merge-base origin/main HEAD)` is empty; merge base `76bcacd23a`, read again on 31 December 2026 after the merges of main `2efc83bb8` and `76bcacd23a`.)

For the closing merge:
- `docs/plan/COSTS.md`: the text comes from TAS1S15's report (line `For the track session: docs/plan/COSTS.md`), which is not written yet; the session adds it.
- Five columns of `tenant.assistant_turns` that `docs/design/part-46.md` section 3 does not show: `attempts`, `cut_steps`, `grounds`, `grounds_overflow`, `yes_statement_hash` (reasons: `docs/DECISIONS.md`, the TAS1S01 line).
- Question of TAS1S10b: the KAS readings are not in the acceptance suite, whose time is full (KAS3 173 to 228 s, KAS6 48 to 65 s, KAS8 103 to 171 s, KAS10 190 to 287 s, KAS7 188 to 361 s). May each limit go down from 12 minutes, and where are they to run regularly?
- Question of TAS1S12b: is a suite of its own wanted for the assistant's cases? It would let the gate count all 92 and 60, and take about 70 s; without it they are counted in full only by `pnpm test`.
- `autobuild/FABLE_OWED.md`: no line for TAS1 (TAS1S13's review is the track's Fable review, verdict `ships`).

## KAS8: missed

`main` (`ebb138158a`, and `76bcacd23a` after the last merge) does not have the keeper's change: no `prepare: true` in `packages/db/src/tenant-db.ts`, nor on this branch. So KAS8 was read without `--gate` (`KAS_STEP=TAS1S14 pnpm kpi:assistant --only KAS8`, exit 0) and **is missed**: statements of one `send` p95 89.07 ms of at most 50 (median 65.48 ms, 164 statements, 200 sends). The other parts hold: no large table read whole, clean-up of 5,000 turns 610.58 ms (at most 1,000), 6 audit rows. The miss is in `docs/HUMAN_TODO.md` 46.TAS1-4 and stays recorded as missed (`pass: false`); the gate reads it again.

## Done when

1. K3 row with step TAS1S14: `K3_STEP=TAS1S14 pnpm kpi:k3`, `END exit 0`; `docs/KPI_LOG.md` has `| 2026-12-31 | TAS1S14 | K3 | list p95 45.4 ms; total 749.2 ms | target met; ...`.
2. The report has the four lines (`Before (branch start):`, `Deploy:`, `Deleted files:`, `For the closing merge:`), with numbers, above.
3. `docs/DECISIONS.md` has `- TAS1S14: acceptance is the step's gate, ...` as its last line, under `## Final build, track TAS1`.

Written by the commands: rows in `docs/KPI_LOG.md` (K3, the KS2 row that `kpi:k3` writes itself, KAS8) and `autobuild/kpi.json`. `docs/acceptance/suites.json` is unchanged. `autobuild/state.json` was already modified when the step began and was not touched.

Rule 14: nothing is built, so no search and no copied file.

Deviations:
- `pnpm verify` and the other "Done when"-independent suites were not run here: the brief gives them to the gate (it differs from the builder rule 7).
- The spec's `pnpm accept:run --only verify` is not used (DECISIONS line).
- The brief says "no new variable": there is one test-only entry, `AI_EVAL_TENTH`, in `.env.example`; nothing to set on a deployment.
- The job is named `assistant.turns.expire` in the code.

Skipped: none by this step. The track's live checks stay in `docs/HUMAN_TODO.md` (46.TAS1-1, 46.TAS1-2, 46.11).
