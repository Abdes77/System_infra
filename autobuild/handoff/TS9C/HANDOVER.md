# TS9C hand-over (chain F, session_016RdqYmDy139R2AT6WUSycZ, 25 December 2026, 02:12 UTC)

- **Done and reviewed:** TS9CS01, TS9CS05a, the merge of main b069e2035 (Fable review: autobuild/reports/TS9CmergeTS9B.review.md, full verify exit 0), TS9CS02, TS9CS03. A second independent Fable review of TS9CS05a: no must; its findings are in autobuild/FINDINGS.md (TS9C-R1 to R3) and in the step TS9CS05c.
- **Running:** TS9CS04 (attempt 1). `node autobuild/ab.mjs start` prints the next action; if its builder is gone, start the agent again, or run the gate when autobuild/reports/TS9CS04.md is there.
- **Before the gate that closes TS9CS04 (its review gate):** `node autobuild/ab.mjs pause "brief of TS9CS05c"`, run the gate, then copy the two files of this folder over autobuild/plan.json and autobuild/steps/TS9CS05c.md (the corrected brief, checked against the code), `node autobuild/ab.mjs replan`, `resume`, `next`. Without the pause the gate issues TS9CS05b at once and its paths are locked.
- **Decided for TS9CS05c:** an export needing over two thirds of its time on the database while a usable copy hangs may still end as `report_too_large`; cancelling a running statement of the copy (packages/db/src) is left to a later track.
- **At the same pause:** add the lines of findings-to-add.md to autobuild/FINDINGS.md (race reading of the stored totals: nothing wrong proven; its F2 is what TS9CS05b does with `tx.asOf`).
- Delete this folder when the track is archived.
