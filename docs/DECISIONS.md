# Decisions

Decisions made without the owner, one line each, newest last. The owner's own decisions are in `docs/SPEC.md` sections 4 to 7.

- Delivery: one pull request at the end of the run, not merged by the run (SPEC 7.9).
- Model policy: `fable` is used only where SPEC section 6 permits it; `autobuild/ab.mjs validate` enforces this through `plan.fable_policy` (SPEC 9).
- The planner and the plan critics read only `docs/SPEC.md` from the owner's documents; the two `ERP-*.md` files in the repository root are not read by anyone in the run.
- PostgreSQL is started with `pg_ctlcluster 16 main start` in every session that needs it, because the container starts with it stopped (SPEC 9).
