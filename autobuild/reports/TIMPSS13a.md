STATUS: DONE

# TIMPSS13a: Figures and documents, everything that does not need undo

The documents say what was built. No code changed. The load changed after S10's measurement (S12a and the repairs after it), so KIMP4 and KIMP5 are measured again: started detached as the last act of this step, and the gate writes its lines at the end of this report.

## Done when

**1. `node autobuild/steps/timps-gate.mjs measured TIMPSS13a KIMP4 KIMP5`.** Before the run: exit 1, "KIMP4 was measured by TIMPSS10 on other code of the load" (the same for KIMP5). It is to be asked again after `node autobuild/steps/timps-gate.mjs wait TIMPSS13a`; this item holds only when the run below is green. A missed target of KIMP5 is then to be read in the `KIMP5:` line.

**2. KIMP1b, KIMP7, KIMP17, K3.**
- `pnpm test packages/server/test/intake/report.test.ts packages/server/test/intake/load-path.test.ts packages/server/test/intake/undo-key.test.ts`: `Test Files 3 passed (3)`, `Tests 12 passed (12)`.
- `pnpm kpi:k3 --gate`: exit 0, `K3: list p95 32 ms, grouped total 549.2 ms (2,000,000 records ...); target met`.

**3. Documents and `pnpm check`.** ARCHITECTURE, "Import: preview, load and report (track TIMPS)"; HOWTO, "Load many records from the server"; HUMAN_TODO, "Loading imports (track TIMPS)" (TIMPS-1 to 3); DECISIONS (new lines `TIMPSS13a`); BUILD_REPORT, "Final build, track TIMPS". Also RUNBOOK, "The key `intake.core`", and FINDINGS. `pnpm check`: exit 0, `selftest ok: 350 fixtures of 51 checks`. `timps-gate.mjs owns TIMPSS13a` and `untouched`: ok.

**4. This report** has the labels below.

**5. The reviewer** checks the claims against the code. Not mine to do.

KPIs: KIMP1b pass (report.test.ts). KIMP7 pass, 3 decisions, and KIMP17 pass (load-path.test.ts). K3 list p95 32 ms, grouped total 549.2 ms, target met. KIMP4 and KIMP5: the lines below, written by the run. KIMP3 (K1, K2) was not run here: S12a read 0 leaks in 5,036 cases and 26,761 of 26,761; S13's run covers the final code. K6 is TIMPSB's.
Before: before the track nothing could preview or load, so KIMP1b, 4, 5, 7 and 17 through a load had no reading. S10 read KIMP5 as load 15.9 min and preview 10.4 s, and KIMP4 as 0 differences in three seeds. K3 is not worse: the last readings of other tracks in docs/KPI_LOG.md are 36.2 to 45.4 ms and 560.5 to 749.2 ms.
Screens owed: the import page of TIMPSB (preview, confirm, progress, report). Owned by no track: "start a new import", Files, Mapping (with the sentences on a column that waits for the person, `column_not_used`, and on `replaced`, in both locales), "What the AI may see", Undo. No row added to autobuild/UI_DEFERRED.md. For the board.
Findings closed: TIMPS1-F2 (18e45c6cca, server side; the screen that shows the currency is owed), TIMPS1-F3 (a11e721ac8, 37978d33e8), TIMPS1-F5 (4f82f7b967; the limit after a restore stays open as its own line), TIMPS1-F7 (58b5b7bd89). S12a's F2, F6 and F7 were repaired in d19d0b1263. New open lines are in autobuild/FINDINGS.md: neutralise, the stored sum, `__proto__`, the self-reference default, `records.csv` off and on, the worker's clock, and the condition on undo.
Not verified: the full `pnpm verify` and the browser suite (S13). K1 and K2 on this tree. Speed with `fsync` on, across a network, beside other workspaces, and of an import that updates records. Two workers on one load. `node tools/test/count.mjs --compare`: it needs the reports of a whole run, which this step does not make.
Still open until undo: S11 (KIMP6, and KIMP17 with undo; now TIMPS2's closing, autobuild/handoff/TIMPS2/S11-undo-over-a-real-load.md); KIMP4 once more with undo in the tree; undo's own feature key, off until S11 has run; "then undo it" of TIMPS-2 and TIMPS1-3.

## count-baseline.json

Not changed. It holds neither `preview-procedures.test.ts` nor `load-start.test.ts` (nor the other new files of this track), so it says no wrong number for them, and `--compare` counts files that are not in it as added, not as missing.

## Also for the session

- `packages/server/test/intake/zz-review.test.ts`, a reviewer's scratch file, is committed and still in the tree. It is not this step's file; it waits for a person.
- The Fable review of S12a names one low fault in main (M1, records quota), which it says is with the chain session (repairs 20, IMP-Q1). No line added to FINDINGS.

Deviations: docs/RUNBOOK.md got its section as "Interfaces" asks, though "Owns" does not list it. The table of the track's measures stands in the new ARCHITECTURE section rather than in the command table another track wrote. The stale sentence of TIMPS1's section ("`webhooks.fanout` ... does not yet") is corrected by a sentence in the new section, not rewritten. `pnpm kpi:k3` also added its KS2 row to docs/KPI_LOG.md, by the tool.

Skipped: none; no live check belongs to this step.

Existing code (rule 14): nothing searched, nothing copied; the step writes documents.
Tenants: 152 -> 3
KIMP4: exit 0 in 279 s
KIMP5: exit 0 in 1260 s, pass: 100000 records (5000 written twice for their own reference): load 19.26 min (1155.8 s, 86.5 records a second), preview 0.21 min (12.6 s); of the load prepare 52.1 s, import 897.5 s, settle 202.7 s, verify 3.1 s, of all that 373.3 s waiting in the queue; 0 runs of jobs failed; 250000 staged rows: first preview 33.7 s, second 41.7 s, no transaction over 2500 ms, 0 runs failed; 4 CPUs (Intel(R) Xeon(R) Processor @ 2.10GHz), PostgreSQL fsync off, synchronous_commit off
