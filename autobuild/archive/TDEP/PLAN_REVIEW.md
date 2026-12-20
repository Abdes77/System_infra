# Plan review of track TDEP (10 December 2026)

Three read-only critics, in parallel, all on Opus at high (Fable reviews wait for the owner;
the completeness critic would have been Fable and is owed in autobuild/FABLE_OWED.md):
completeness and architecture (12 findings, 6 MUST), step design (15, 5 MUST),
model/effort/cost (9, 3 MUST). Merged into 25 items: `autobuild/.plan-findings-r1.md`.

Round 1: the planning agent applied items 1-5 and 7-25. Item 6 (run K1, K2 and the browser suite
once per attempt instead of twice) was not applied: ab.mjs runs the gate after the builder
reports, so the builder cannot quote the gate's readings, and moving the long suites to an earlier
step would rerun them on every retry of that step. The accept step's `why` records this.

Main changes: no `fable` in `models`; the build of the functions and the deploy-build check are
two steps; a `CRON_MODE=external` build switch for plans without every-minute cron; functions are
Node `(req, res)` listeners checked over real HTTP; scan by esbuild metafile; the test hosting mode
is narrowed to exactly `vercel.app` with one label per app, self-signup refused in test mode and
the app host never resolved as a workspace; the independent review has its own review; documents
come before the accept step, which is last.

`node autobuild/ab.mjs validate`: no errors, no warnings. One round was enough.
