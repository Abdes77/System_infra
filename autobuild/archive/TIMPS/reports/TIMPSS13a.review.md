# TIMPSS13a, review

Reviewer: an agent that did not see the work. Read: the brief, `git show 30bd8d6011`, and the code the documents speak of: `intake/{rows,preview,preview-read,unused,load-start,load,hand-over,room,known,held,settle,load-end,report,mark}.ts`, the jobs `intake-{preview,load,run,sweep}.ts`, the procedures, `undo-key.test.ts`, `load-path.test.ts`, and the signatures of `store.ts`, `stage.ts` and `uploads.ts` that HOWTO names.

Documents only. No code, test or protected path was changed, so KIMP4 and KIMP5 are still of this code.

## Found and changed

1. **SHOULD. Two faults that `main` has too were described in `autobuild/FINDINGS.md`; the repository is public.** They stand there now as TIMPS-F1 (CSV exports, medium) and TIMPS-F2 (the import plan, low), by number, area and severity. The medium is this review's estimate; no earlier report gives one. What stays of TIMPS1-F3 is shortened in the same way.
2. **SHOULD. `docs/BUILD_REPORT.md` gave S10's figures for KIMP4 and KIMP5, from before S12a's repairs, and sent the reader elsewhere for the final ones.** It now has S13a's: load 19.3 min, preview 12.6 s, 0 twice and 0 lost in three seeds. S10's stand beside them with the other machine.
3. **Low. `docs/ARCHITECTURE.md`.** The outcome of a preview row is `skip`, not `skipped` (that is the result of a load). The list of when a link has no hash lacked three cases: a later collect, a record the person cannot read any more, a dropped or refused reference to the own table. `field_not_writable` is about the person's right, not about what the field takes.
4. **Low. `docs/HOWTO.md`.** Who followed the steps could meet two refusals that were not named: `configuration_needed` without `confirm.leaveOut`, and `imports_off` without `records.csv`. And it is `startLoad` that refuses a support session, not every function of the list.
5. **Low. `docs/DECISIONS.md`.** The order of judging belongs to the preview's job as much as to `preview.get`. The line on `LOAD_ROWS_PER_SECOND` now says what S13a read: 86.5 a second; the preview said 1,016 s and the load took 1,156 s.

## Checked and right

- The phases, the batch (1,000 rows, 5 MB, one action), `create` and `upsert`, `id_taken`, the codes a load ends with, closing a load, the sweep's 8 days, the wait for room (30 s, 40 times, `{ runId, wait }`), what `report.get` and `report.skipped` answer, the notice, the mark.
- No migration, table, package or feature key is new, and T06C's files are as in `main`.
- No `intake.undo` procedure exists; RUNBOOK, FINDINGS, HUMAN_TODO and ARCHITECTURE say so and carry the condition of S11.
- The commits named under "Findings closed" exist, are in this branch and are the right steps. K1, K2 and the 172,743 tests are as S12a and S09b reported them.
- The three rows of section 10 of ARCHITECTURE agree with the handlers.

## Commands

- `timps-gate.mjs measured TIMPSS13a KIMP4 KIMP5`, `owns`, `untouched` and `report` with the six labels: ok. So item 1 of the builder's report, which was open when it was written, holds.
- `pnpm test` of `report.test.ts`, `load-path.test.ts`, `undo-key.test.ts`: 3 files, 12 tests passed (before the edits, which touch no code).
- `node tools/verify.mjs --only check`, after the edits: ok.

## Not checked

- `pnpm kpi:k3 --gate` was not run again: its last reading in `autobuild/kpi.json` is 33.8 ms and 544.5 ms, target met. The builder's report names an earlier run of the same day (32 ms, 549.2 ms); both are in `docs/KPI_LOG.md`.
- KIMP4 and KIMP5 were read from their logs, not run. Typecheck and lint were not run: no code changed. The brief names no fault to plant.
- The lines "measured" and "reproduced" in FINDINGS were compared with the reviews they come from, not tried again.

## Left open

- `packages/server/test/intake/zz-review.test.ts`, a reviewer's scratch file, is still in the tree, as the builder says. It should go before S13's run; this review may not change code.

Verdict: no MUST open.
