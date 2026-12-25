# TS10B: hand-over of 25 December 2026

**Newest state: `autobuild/handoff/TS10B/HANDOVER.md` (25 December 2026). Where the two differ, it holds.**

Nothing failed. The board says who holds the track; if another chain took it over, that session goes on, not this one.

**Where it stands.** 16 of 42 steps are done and reviewed (01 to 05, 06a, 07a, 08, 09, 09a, 10, 11, 12, 12a, 13, 13a).
Nothing is issued. The run is paused for the merge of `main` f4948a84c, which is made (`reports/TS10B.merge3.md`) and
was reviewed (`reports/TS10B.merge3.review.md`). It holds the keeper's repairs 5, for which TS10BS14a had waited (board orders 448, 450, 455, 458).
The next step is TS10BS14a, whose full `pnpm verify` is the first one on this merge.

**To go on:**

1. `git pull`; in a new container also `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`,
   `pnpm db:migrate --target test`, `--target moved --no-generated`. In a new session `node autobuild/ab.mjs takeover`.
2. Switch the check-in of this session on (`watchdog` in `state.json`; a new session makes its own).
3. Have the merge reviewed. No migration was needed.
4. The briefs TS10BS14a and TS10BS15 and their titles in `plan.json` were corrected with the merge: run
   `node autobuild/ab.mjs validate`, then `replan`.
5. `node autobuild/ab.mjs resume`, then `next`.

**Traps:**

- Before a long run: `su postgres -c "vacuumdb --full --analyze -q -d erp_test"`; a bloated test database makes tests time out.
- A new test that builds an index beside other test files uses its own scratch database (`TS10BS12.review.md`).
- The first full `pnpm verify` of a step is often red on tests the step did not touch (time limits, shared tables). Those
  that passed alone: `request-path.test.ts`, `prune-test-tenants.test.ts` case (d), `fx-path.test.ts` beside
  `fx-rates.test.ts`, `knowledge.test.ts` (set-up). At closing, enter those not yet in `FINDINGS.md`.
- Fable: at the stop after TS10BS18, see "Fable" in `PLAN_REVIEW.md`. The second hold is after TS10BS33 (needs TS10S).
- `git fetch --unshallow origin` before closing, or `frozen.mjs --reviewed` fails on old lines.

**Told to chain A:** board order 240 is closed by 3814 (step `25ceee8d2`, review `f885ee6f7`). On `main` it works only
together with 3811, 3812 and 3813, byte for byte; nobody has tried that yet.
