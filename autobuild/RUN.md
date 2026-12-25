# TS10B: hand-over of 24 December 2026, 07:55 UTC

The account pauses from about 08:30 UTC on 24 December to 29 December 16:00 UTC (chain A, the owner's 80 % rule). Nothing
failed. The board says who holds the track; if another chain took it over, that session goes on, not this one.

**Where it stands.** 15 of 42 steps are done, reviewed and pushed (01 to 05, 06a, 07a, 08, 09, 09a, 10, 11, 12, 12a, 13).
Nothing is issued, nothing is unreviewed, no unfinished work exists. The run is paused; the next step is TS10BS13a.

**To go on:**

1. `git pull`; in a new container also `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`,
   `pnpm db:migrate --target test`, `--target moved --no-generated`. In a new session `node autobuild/ab.mjs takeover`.
2. Switch the check-in `trig_01XGAMALkeciT2pgLJJo4RUY` on (a new session makes its own).
3. `main` is merged (`60cd040ec`, `b069e2035`; `reports/TS10B.merge2.md`, its review `TS10B.merge2.review.md`): no migration was
   needed, and `legalEntity` has its row in `packages/records/test/move/columns.test.ts`.
4. The plan is corrected (`PLAN_REVIEW.md`, rounds nine and ten): new step TS10BS13a before TS10BS14. Run `validate`, then `replan`.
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

## Hold before TS10BS14 (board orders 448, 450, 455, 458)

TS10BS13a runs first. TS10BS14 does not start before the keeper's repairs 5 (time format and cursor comparison of the
record store, one exported helper each) is in `main` and merged here, unless the chain session of chain E writes
otherwise. After the gate of TS10BS13a: `node autobuild/ab.mjs pause "waits for the keeper's repairs 5"`.
