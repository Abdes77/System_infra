# TIP8 is parked (25 December 2026, 13:40 UTC)

Parked by order 904 of the board: the owner's order of groups (372, 825) puts the industry modules
(parts 48 to 57) last. Nothing is wrong with the work. The track goes on when the chain session or
the board says so.

## What stands

- TIP1's reviewed commit 25de35e6e is merged without its run files (d324652d8; reason in
  `docs/DECISIONS.md`, "Final build, track TIP8"). After the merge typecheck, lint and check
  passed, and so did the tests of `packages/industry-packs` and `tools/kpi/test/industry`, two of
  them only when run without a typecheck beside them. No full `pnpm verify` was run.
- **DRAFT, NOT REVIEWED:** `autobuild/plan.json` (17 steps), `autobuild/steps/` (17 briefs) and the
  lines `- TIP8 plan:` in `docs/DECISIONS.md`. `ab.mjs validate`: 0 errors, 4 expected warnings
  (S04, S05, S06 and S08 protect files that S01 and S04 make). The gate commands were never run.
- `autobuild/SPEC.md` is the working copy of `autobuild/specs/TIP8/SPEC.md` with three
  corrections: one full verify for each build step, `main` merged by the orchestrator at closing,
  the browser file is `e2e/admin/layers.spec.ts`.
- `ab.mjs init` was not run: there is no `state.json`, and no product code is written.

## What comes next

1. Read order 904 and what follows it on the board; go on only when TIP8 is released.
2. New container: `git fetch --unshallow origin` if shallow, `pg_ctlcluster 16 main start`,
   `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`. A new check-in (the old one is deleted).
3. Bring in what is new, with a line in `docs/DECISIONS.md`:
   - TIP1: by `main` when it has landed, else its newest reviewed head without its run files. The
     chain session says a repair of `checkPack`, TIP1's S08, is on its way: S14 rests on it.
   - TIP9: the chain session says it is ready at a25623c11f; its state on the board at 13:39 UTC
     was 8 of 9 steps. Check it before use.
4. Compare the briefs with the code as it is then: paths, line numbers, `MODULE_RANKS`, T15D,
   TIP1's folder of packs and the check `neutral-words`. All were read on 25 December 2026.
5. Review the plan (`autobuild/CHAIN.md`, step 4). Three critics (completeness and architecture;
   step design; model, effort and cost) were started and stopped at the parking before they
   reported, so all three run again. Then write `autobuild/PLAN_REVIEW.md`.
6. `node autobuild/ab.mjs init`, then the loop. composeStack comes with S04; the modules of parts
   49 to 57 may start when S09 is pushed.

## Finding for TIP1

`packages/industry-packs/test/check-any.test.ts:226` took 4,687 ms of its 5,000 ms limit with nothing
beside it, and timed out beside a typecheck. Told to the chain session on 25 December.
