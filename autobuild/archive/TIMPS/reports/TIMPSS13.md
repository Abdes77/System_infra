STATUS: DONE

# TIMPSS13: Acceptance of the server half

The server half (part A) is ready to merge as far as this step's local checks and the ruling on the whole run go. There is no whole green run yet (see `Whole run:`). No code was changed by this step.

Whole run: GitHub's run 53147659894 on 49df4b134f (bundle 7, main a068347301), every job green. Before it, 53125293797, on commit 9adaaa8442 with main 954aa3f539 in it: 12 of 14 jobs green, among them static, all three browser jobs, portal and second-factor. Red: `tests (4)`, only `packages/permissions/test/opened-fields.test.ts` (over its 5 s limit; red in main's own run 53124444360 too; repaired by 2e026384a0, which the chain session joins); `tests (8)`, `apps/client/test/chat.test.tsx` ("the plan has no AI chat …") and `packages/server/test/health/queue-lag.test.ts` ("stays 200 with a pointer due tomorrow", the database had too many clients). The chain session knows both as chance and repairs or passes them on; a second attempt of job 8 was begun and cancelled at its word, so nothing proves here that they pass. So there is no whole green run yet: the run of bundle 7, in which TIMPS lands, is that run, and its number comes from the chain session. These figures are those of the brief and of the ruling (board orders 1031, 1214, 1420); the builder did not read GitHub itself. The reviewer did: attempt 1 of the run has these three red tests and no other, `packages/permissions/test/opened-fields.test.ts` is red in main's run too, and GitHub's job `verify`, which only sums up the others, is red for them and not counted in the 14.

## Done when

| Item | Command | Result |
| --- | --- | --- |
| typecheck | `node tools/verify.mjs --only typecheck` | exit 0 (65 of 65 tasks, from the cache) |
| lint | `node tools/verify.mjs --only lint` | exit 0 (149 warnings, 44 infos) |
| check | `node tools/verify.mjs --only check` | exit 0; `selftest ok: 350 fixtures of 51 checks` |
| The three acceptance items, full checkout (not shallow, not sparse) | `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` | exit 0; `pass check:selftest`, `pass frozen:reviewed`, `pass e2e-gate:reviewed` |
| Gate | `node autobuild/steps/timps-gate.mjs untouched`, `deleted`, `owns TIMPSS13` | each `ok` |
| The code is that of the run | `git diff --stat 9adaaa8442 HEAD` | only files under `autobuild/` and `docs/`; no code file |
| Labels | this report | `Requirements:`, `Ready:`, `Deploy:`, `Deleted files:`, `Screens owed:`, `Not verified:`, `Whole run:`, `Condition for undo:` |
| The reviewer | not mine to do | reads the claims, changes no code, never runs the full verify |

Requirements: where each is proved (`T` = packages/server/test; every file named here ran green in the whole run above, but for `load-once.slow.test.ts`, which no whole run takes in: S13a ran it; this step did not run them again).

- Q40.130 one row step: `T/intake/rows.test.ts`; `T/intake/hand-over.test.ts` "hands over every kind of value cell for cell as the preview showed it". `prepareRow` is in `intake/rows.ts`; `preview.ts` (`judgeRows`, for preview and answer), `preview-read.ts`, `hand-over.ts` and `known.ts` call it.
- Q40.131 row identity: `T/intake/rows.test.ts`, "the key of a row"; `T/intake/preview.test.ts` (identical and duplicate rows).
- Q40.132 references, people, options: `T/intake/rows.test.ts`, "a reference" ("says why there is no record, and the field decides on the row": also one the person cannot read; "never leaves its project or its workspace"); people and options: "names what a value is dropped for, in the plan and in the workspace, and never the value".
- Q40.133 preview: `T/intake/preview.test.ts` ("writes nothing outside staging, its run and the log"), `preview-procedures.test.ts` ("is outdated once the plan changed"; `mayStillRefuse`).
- Q40.134 hand-over: `T/intake/hand-over.test.ts`, with T06C's real job `records.import`; the one transaction: "the four writes".
- Q40.135 load: `T/intake/load-start.test.ts` (refusals in order), `load.test.ts` ("between its two commits", references to the own table).
- Q40.136 every row ends once: `T/intake/settle-load.test.ts` (past 100 errors, restore in a slice), `load.test.ts` (stopped after any commit; "every end leaves what a new preview goes on from"), `load-once.slow.test.ts` (KIMP4, run by S13a).
- Q40.137 never over a person's work: `T/intake/hand-over.test.ts` ("leaves a record alone that was changed here"), `settle-load.test.ts` (`changed_during`).
- Q40.138 rights of the moment: `T/intake/load.test.ts`, "between two batches" (a field read-only, the right to create gone, the person gone: no later row); `hand-over.test.ts`, "the rights of now".
- Q40.139 quotas and billing stage: `T/intake/load-start.test.ts` and `review-load.test.ts`, "the quota of records"; `T/jobs/accounts.test.ts` (`intake.preview`, `intake.load`), `T/billing-stage/matrix.test.ts`, `T/intake/sweep.test.ts` (`restricted`, `shut`); no write by a load at work: `load.test.ts`, "the account is not open any more: nothing is written until it is again".
- Q40.140 report: `T/intake/report.test.ts`, `report-parts.test.ts`, `run-hidden.test.ts`.
- Q40.141 notices: `T/intake/report-parts.test.ts`, "the notice of a load"; `T/notifications/kinds.test.ts`.
- Q40.142 isolation and permissions: `T/isolation-inputs/intake.ts`, `T/isolation-jobs/intake.ts`, `T/isolation/intake.test.ts` with cases 2, 4, 5, 6, 7, 13, 14, 16, 17, 18; `packages/permissions/test/matrix/part-40-load.test.ts`.
- Q40.143 the whole path: NOT met. `T/intake/load-path.test.ts` goes from a workbook to the report; undo and KIMP6 are TIMPS2's closing.
- Q40.144 documents: `docs/ARCHITECTURE.md`, "Import: preview, load and report (track TIMPS)", HOWTO, RUNBOOK, HUMAN_TODO, DECISIONS, BUILD_REPORT, `autobuild/FINDINGS.md` (`TIMPSS13a.md` and its review). Complete but for undo.
- Q40.145 what has no home: `T/intake/preview.test.ts`, "what has no home"; `load-start.test.ts` ("an option only the file holds needs the person to leave it out", "what the plan leaves behind"); `report-parts.test.ts` ("keeps what has no home").

Ready:

TIMPS, part A (the server half). Branch `claude/final-build-timps-e`; head 999d8b4f39 (this step; also on origin) plus the commit of its review and of the readings of K1 and K2 (reports, documents and build files, no code). Code as in 9adaaa8442, with main 954aa3f539 in it. Main has moved on since; per the brief it was not merged here, the chain session joins it.

- Steps done: S01 to S10b (with S07a, S08a, S08b, S09b), S12a with the small repair after it, S13a, S13. S11 (undo over a real load) is moved to TIMPS2's closing.
- KPIs: KIMP1b pass, KIMP7 pass (3 decisions), KIMP17 pass (through a load, without undo); KIMP4 0 twice and 0 lost (S13a); KIMP5 pass, 100,000 records: load 19.26 min, preview 0.21 min (S13a, PostgreSQL `fsync` off); K3 list p95 33.7 ms, grouped total 509.7 ms (last reading in `autobuild/kpi.json`), target met; K1 0 leaks (5,476 cases, 174 of 174 tables, 414 of 414 procedures, 90 of 90 jobs) and K2 28,434 of 28,434, measured by the session on this code on 1 January 2027, both with `--gate`, exit 0. KIMP6 not met here. K6 is TIMPSB's.
- This is part A. Part B (`autobuild/specs/TIMPSB/`) still brings the import page `/settings/data-imports` for preview, confirm, progress and report; its frame comes from TIMPSC. Until then an import runs only through the API, and the key `intake.core` stays off.
- Undo is not in what lands: Q40.143 and KIMP6 are open, see `Condition for undo:`.
- Requirements proved as listed above. Nothing is owed on Fable (`autobuild/FABLE_OWED.md`, line `TIMPS | TIMPSS12a`).
- Open, low or medium, in `autobuild/FINDINGS.md`, none high: among them TIMPS-F1 and TIMPS-F2 (by number only; both also in main). S12a's review also named one low fault of main (M1 of that review) to the chain session.
- One file waits for a person: `packages/server/test/intake/zz-review.test.ts`, a scratch file of a reviewer with four tests that print. It is committed and runs in every whole run (7 s on GitHub); a safety check refused its deletion.
- For the board: the `Screens owed:` below. May start, once TIMPS is in main: TIMPSB (also needs TIMPSC in main), the steps of TIMPVW that need TIMPS in main (S06), and TIMPS2's closing (S11, also needs TIMPS2 in main).
- `Deploy:`, `Deleted files:`, `Whole run:` and `Not verified:` as in this report.

Deploy: nothing. `git diff --stat 954aa3f539...HEAD` (159 files before this step, which adds only reports and documents): no migration, no online step, no change of a dependency or lockfile, no feature key added, no deployment or workflow file. `.env.example` gains `KIMP4_SEED`, read by one slow test only; no process needs it to start. `package.json` gains the script `kpi:intake`. No start-up check of this track. What the worker does anew: it registers the jobs `intake.preview` and `intake.load`, which nothing queues while `intake.core` is off, and `webhooks.fanout` asks for each change whether an import wrote it (an ordinary save goes out as before: `T/webhooks/fanout.test.ts`).

Deleted files: none. `git diff --name-status --diff-filter=D` is empty for `954aa3f539...HEAD` and for `origin/main...HEAD` (without `autobuild/archive`); the gate's `deleted` is ok.

Screens owed: TIMPSB: preview, confirm, progress, report. TIMPSC (its spec of 30 December, which is newer than the "owned by no track" of `TIMPSS13a.md`): "start a new import", Files, Mapping, "What the AI may see", and Undo (needs TIMPS2 in main). The screens must carry the sentences on a column that waits for the person, `column_not_used` and `replaced`, in both locales, and the preview must show a fixed currency that is not the workspace's (TIMPS1-F2). No row added to `autobuild/UI_DEFERRED.md`.

Condition for undo: "Undo stays off for everybody until this step has run, green and reviewed, with both tracks in `main`. Today (d209f03bab) undo has no key of its own: `intake.undo.start` and `intake.undo.kept` name `intake.core`, and with it undo would open wherever imports are on. So TIMPS2 gives them a feature key of their own before it lands (proposal: `intake.undo`, off; the description of `intake.core` in `packages/config/src/features.ts` loses the word "undo"). The test "undo has a key of its own" of TIMPS is red otherwise. The key goes on only after this step." (`autobuild/handoff/TIMPS2/S11-undo-over-a-real-load.md`; "this step" there is S11. The first and the last sentence are the condition.) On this branch no `intake.undo` procedure exists, and `packages/server/test/intake/undo-key.test.ts` guards the key.

Not verified:

- A whole green run on this code (see `Whole run:`). Nothing here shows that the three red tests pass.
- This tree with the main of today; no merge of main was made.
- The full `pnpm verify`, the browser suite and the tests of the packages were not run by this step.
- K1 and K2 are not in this list: measured on this code, see `Ready:`.
- Speed with `fsync` on, across a network, beside other workspaces, and of an import that updates records. Two workers on one load. The cost of counting records before each batch in a very large workspace.
- `node tools/test/count.mjs --compare`: it needs the reports of a whole run.
- Undo in any form (S11).

Deviations: rule 7 asks for `pnpm verify`; the brief forbids a whole run here, so only its phases typecheck, lint and check were run. `pnpm accept:run` rewrites `docs/acceptance/suites.json`, which this step does not own; the builder wrote the file back, but the step's commit holds new times of the three items all the same (all `pass`), most likely from the gate's own run of the command. `docs/BUILD_REPORT.md` is corrected by the reviewer in five places.

Skipped: none; no live check belongs to this step.

Existing code (rule 14): nothing searched, nothing copied; the step writes a report.
