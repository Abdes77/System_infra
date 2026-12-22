# Track TS9B is paused

Paused 22 December 2026, about 16:40 UTC, by the owner's order ("pause all the sessions for now
until I coordinate the work between the 3 accounts"), passed on by session_016VpDmnaWtSiqbzQitK2wtr.
It resumes only on the owner's word. The scheduled check-in `trig_01QDtfjgWZcRKucv1yNdjc1K` is
disabled and stays so until then.

## Where it stands

- Phase: planning (autobuild/CHAIN.md, "A track session, step by step", item 3 written, item 4 not
  started). No run exists yet: no `state.json`, `ab.mjs init` not run. 0 of 16 build steps done; no
  product code, migration or test written.
- Written and committed as plain files (no patch, nothing left out): `autobuild/plan.json`,
  `autobuild/steps/` (16 briefs, `TS9B-common.md`, the gate checks `ts9b-checks.mjs`),
  `autobuild/SPEC.md` (its last section overrides the older requirement text above it), the TS9B
  sections at the end of `docs/DECISIONS.md` and `autobuild/FABLE_OWED.md`.
- **The plan is a draft that nobody has reviewed.** Do not build from it before item 4.
- Based on 7e909bbd (contains `main` at 6befe96f).

## Measured or checked

- `node autobuild/ab.mjs validate`: 0 errors, 1 warning (the last step is documents, not `accept`;
  intended).
- PostgreSQL refuses the design's row key for long dimension values (error reproduced by the
  planner), so the plan keys rows by a SHA-256 of the dimensions.
- No product KPI was measured and no perf seed was run.

## Not done or not checked

- The three plan critics and `autobuild/PLAN_REVIEW.md`.
- `pnpm check` over the edits of `docs/DECISIONS.md` and `autobuild/FABLE_OWED.md` (stopped before it
  gave a result).
- `ts9b-checks.mjs`: only `report`, `cases`, `scope` and `suites` were tried, and only on failing
  input; `fullrun`, `readings` and `docs` never ran.
- `TS9BS13.md`: the 15 GB disk need and the run times are estimates from old reports.

## Facts and findings not written elsewhere

- The clone is shallow: `node tools/checks/frozen.mjs --reviewed` needs
  `git fetch --unshallow origin` first (the gate of S14, and S15, do it).
- Risks for the critics to weigh: no "as of" text on screens until the mock-ups, so a person's own
  save can be missing from a figure for about 30 s; the 30 s lag target (TS9B-KT3) is tight; upkeep
  adds audit rows for busy tenants.

## Overlap with other tracks (other branches were not read)

- TS9C: `thenBy`; its spec still says KT1 and KT2, which collide with tax and accounting.
- T12I: erasure of a record must call `rebuildRollups`.
- T12D: QT12D-TK3.1 and TK3.2 for live totals.
- Any track that edits `packages/records/src/store/totals.ts`, `packages/server/src/context.ts`,
  the server's `jobs/index.ts`, the counts in `tenant-tables.ts` or the limits in
  `tools/accept/suites.json`.

## To resume

1. `pg_ctlcluster 16 main start; pnpm install --frozen-lockfile; pnpm db:setup`, enable the check-in,
   delete this file.
2. If `main` moved, let the critics compare the briefs with it.
3. Item 4: three read-only critics in parallel on Opus at high, findings to a planning agent, then
   `autobuild/PLAN_REVIEW.md`.
4. `node autobuild/ab.mjs validate`, `node autobuild/ab.mjs init`,
   `node autobuild/ab.mjs watchdog trig_01QDtfjgWZcRKucv1yNdjc1K`, then `node autobuild/ab.mjs start`.
