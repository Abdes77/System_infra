# TS10B: traps of a new container

What stands where: `autobuild/handoff/TS10B/HANDOVER.md`.

**A new container:** `git pull`, `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test`,
`--target moved --no-generated`. In a new session `node autobuild/ab.mjs takeover`, and a check-in of its own (`watchdog` in `state.json`).

**Traps:**

- Before a long run: `su postgres -c "vacuumdb --full --analyze -q -d erp_test"`; a bloated test database makes tests time out.
- A new test that builds an index beside other test files uses its own scratch database (`TS10BS12.review.md`).
- The first full `pnpm verify` of a step is often red on tests the step did not touch (time limits, shared tables). Those
  that passed alone: `request-path.test.ts`, `prune-test-tenants.test.ts` case (d), `fx-path.test.ts` beside
  `fx-rates.test.ts`, `knowledge.test.ts` (set-up). At closing, enter those not yet in `FINDINGS.md`.
- Fable: at the stops after TS10BS18 and TS10BS33a, see "Fable" in `PLAN_REVIEW.md`. The second hold is over.
- `test:legacy` (501 s here, limit 225 s): TS10BS32a, and `PLAN_REVIEW.md`, "When TS10BS35 ends BLOCKED".
- `git fetch --unshallow origin` before closing, or `frozen.mjs --reviewed` fails on old lines.

**Told to chain A:** board order 240 is closed by 3814 (step `25ceee8d2`, review `f885ee6f7`). On `main` it works only
together with 3811, 3812 and 3813, byte for byte; nobody has tried that yet.
