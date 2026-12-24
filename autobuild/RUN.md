# TS10B: hand-over of 24 December 2026, 07:55 UTC

The account pauses from about 08:30 UTC on 24 December to 29 December 16:00 UTC (chain A, the owner's 80 % rule). Nothing
failed. The board says who holds the track; if another chain took it over, that session goes on, not this one.

**Where it stands.** 15 of 41 steps are done, reviewed and pushed (01 to 05, 06a, 07a, 08, 09, 09a, 10, 11, 12, 12a, 13).
Nothing is issued, nothing is unreviewed, no unfinished work exists. The run is paused; the next step is TS10BS14.

**To go on:**

1. `git pull`; in a new container also `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`,
   `pnpm db:migrate --target test`, `--target moved --no-generated`. In a new session `node autobuild/ab.mjs takeover`.
2. Switch the check-in `trig_01XGAMALkeciT2pgLJJo4RUY` on (a new session makes its own).
3. **Merge `main`** while the run is paused, by `CHAIN.md`; have the merge reviewed. Then check that
   `tenant_fn.rule_of_restore` refuses no table a restore needs: `packages/db/test/restore/rule.test.ts` on the merged
   tree; if it does, a small migration like 3813, with the next free number after 3814.
4. **Correct the plan before TS10BS15** (a planner, then `validate`, `replan`; TS10BS14 may be affected too):
   - The index of a text column is `left(f, 200)`. It keeps long values from breaking a save, but under row security
     PostgreSQL never uses it as an index condition, because `left` is not leakproof. Measured by the builder and
     confirmed by the reviewer (`reports/TS10BS13.md`, `reports/TS10BS13.review.md`). TS10BS15's "filter on a flagged url
     field is found through an index" cannot pass as written.
   - What worked in their tests: an index on `md5(f)`, or a stored generated column. The renderer's check
     (`checkRenderedSql`) must allow the new form and nothing else, so it needs the same review as TS10BS13.
   - **`numeric` columns have the same limit** (`numeric_eq` is not leakproof): number and money filters need a decision
     too. Date, time, uuid and bigint are fine. Look at the later steps that count on these indexes and at the KPI steps.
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
