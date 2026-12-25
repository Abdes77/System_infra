# Hand-over of track TIP1 (the industry pack)

Chain F, session session_016RdqYmK5KxQ2eMupviv89j, branch `claude/final-build-tip1`. The truth is
`autobuild/state.json`; this page says what it does not.

## State on 25 December 2026, 09:35 UTC

- Done and reviewed: TIP1S01, TIP1S02 (a678d6452; TIP8 and TIP2 may start from it).
- Done and reviewed too: TIP1S15, the runner `tools/kpi/industry.mjs` (61163375c, sent to the chain
  session for TIP9, TIP10 and TIP14).
- Done and reviewed too: TIP1S16, the finish of the words.
- Done and reviewed too: TIP1S04 (patterns).
- Done and reviewed too: TIP1S03 (sections). Then main is merged, then TIP1S05.
- Then, in the order of the plan: S05, S06, S07 (TIP8 waits for S05 to S07), S12, S08,
  S09, S10, S11, S13, S14.

## To go on

1. `pg_ctlcluster 16 main start`. In a new container also `pnpm install`, `pnpm db:setup`,
   `pnpm db:migrate`.
2. `node autobuild/ab.mjs start` (a new session: `takeover`), then the loop of
   `autobuild/ORCHESTRATOR.md`. If the work of the step in hand is in the tree without a report, only its full verify
   and its report are missing.

## What is good to know

- One full verify takes 45 to 56 minutes on 4 CPUs (about 96,900 tests). `fsync` is off on the local test
  database (docs/DECISIONS.md).
- The plan tool refuses changes while a step is issued, and a passed gate issues the next step at
  once. To correct briefs: `ab.mjs pause <reason>` before the last gate of a step, then the gate,
  the corrections, `replan`, `resume`.
- `main` is merged once, at closing (`autobuild/CHAIN.md`, step 6 b), not before TIP1S14.
- The web-fetch tool fails in this container; `curl` works for most hosts. The facts of the packs
  were read on 25 December and stand in the briefs of TIP1S09 and TIP1S10.
- No line of `FABLE_OWED.md`: no step of this track is on the list of `COORDINATION.md` section 13.
