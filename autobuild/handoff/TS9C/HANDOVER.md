# TS9C hand-over (chain F, session_016RdqYmDy139R2AT6WUSycZ, 25 December 2026)

- Done and reviewed: TS9CS01, TS9CS05a, the merge of main b069e2035, TS9CS02, TS9CS03, TS9CS04, TS9CS05b (Fable permissions reviews of TS9CS05a, TS9CS04 and TS9CS05b done: no must finding; repairs of the last in TS9CS05d), TS9CS05d, TS9CS05c (built and reviewed; full verify exit 0, 2,567 s). TS9CS05e, TS9CS06 (built and reviewed; full verify exit 0 on the merged tree, 3,470 s), TS9CS07 (built and reviewed; K1 and K2 gates and the full verify green). TS9CS08 (built and reviewed; TS9B-KT1 38.91 ms, full verify exit 0). TS9CS09 (built and reviewed, full verify exit 0; the one Fable reading done, no must finding, TS9C-R8 and R9 recorded). 13 of 16 steps.
- The briefs of TS9CS08 to TS9CS12 are in place; nothing waits outside the plan.
- Main b0f3c081f is merged (362b85f53: typecheck, lint, check and 30,754 targeted tests green). Next: `node autobuild/ab.mjs start` (TS9CS10; `resume` first if paused), then the loop of autobuild/ORCHESTRATOR.md. No Fable reading is owed any more.
- Seen in the TS9CS05d review: `pnpm kpi:k1` red in 2 of 4 runs on lifecycle.test.ts line 1097 (`queued` for `running`), likely cause and repair in autobuild/FINDINGS.md, TS9C-R7 (not this track's code). If a full verify is red in that case only: record it, run once more.
- To change a later brief: `ab.mjs pause` before the gate that closes a step, then edit, `replan`, `resume`, `next`.
- Fable (board orders 871, 874, 877, passed on by the chain session at 11:08 UTC): only the one required independent review of a change to tenant isolation, sign-in or permissions before the merge. For this track it is done (TS9CS09); no other step gets one. Everything else on Opus at high.
- At closing: delete this folder.
