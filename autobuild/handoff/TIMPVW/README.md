# TIMPVW: where the track rests (30 December 2026, 20:05 UTC)

Closed: S01, S02, S03, S05, each reviewed. S05c is built, its own tests, figures and `static` passed; its gate has not run and it is **not reviewed**. It lies here as
`S05c-unfinished.patch`, on 787bf7dead (its report is in it), and is issued in `autobuild/state.json`.

**Owed: one whole run** of S02, S03, S05 and the merge of main 44b7b2e62c, on 787bf7dead. The first (18:50 to 19:50 UTC) had 172,487 passed and one failure that is not ours,
`apps/client/test/billing-change.test.tsx`, a race under load; the keeper knows. A second began at 20:02. Its log is `/tmp/timpvw-B-verify.log`, only on the machine it ran on.

Next:

1. S05c's gate asks for that run (`green B TIMPVWS05c`). Green: `node autobuild/ab.mjs gate --wait 540`. No green run or a new machine: `git apply` the patch when its files are not there,
   run `whole B` in a clean worktree on 787bf7dead as a background command, then the gate. No tests, typecheck or lint beside a whole run.
2. The review of S05c (opus, high). Before the gate that closes it: `node autobuild/ab.mjs pause "main and the plan"`, so that S04 is not issued.
3. Merge main (it has a repaired `ab.mjs`), `pnpm install`, `static`; `python3 autobuild/handoff/TIMPVW/plan/replan3.py` (adds S05e, names in the place of ids, and S05d, no less than the
   file, between S05b and S07; both agreed by the chain session), `git rm -r autobuild/handoff/TIMPVW`, `ab.mjs replan`, `resume`.
4. S04. One whole run for S05c, S04 and that merge, on the last commit of S04 (order 1214 b).
