# T13D, owner pause of 22 December 2026, 16:47 UTC (relayed by chain B)

- Done and reviewed: T13DS01, 02, 03a, 03b, 04, 05, 06, 07, 08 (9 of 12).
- In progress: **T13DS09** (harden), build attempt 1. Its builder reported DONE
  (`autobuild/reports/T13DS09.md`); its own `pnpm verify` exited 0 twice (1,497 s, 1,428 s).
  **Its gate has not passed and its independent review has not started.** Its work is in the
  PAUSE commit.
- Gate run 1 failed: `pnpm verify` exited 1 twice, each time only on
  `packages/server/test/connectors/leak.test.ts` (outside the track) at its 5 s limit; 50,335
  other tests passed. Gate run 2, on a rebuilt test database, was stopped by the pause.
- Not started: T13DS10 (acceptance), T13DS11 (documents), closing, pull request.

## Next action on resuming

1. `node autobuild/ab.mjs takeover` (new session) or `resume` (same session).
2. In a new container: `git fetch --unshallow origin` (`frozen.mjs --reviewed` needs the full
   history), `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`.
3. Build no code. Run the gate of T13DS09 again on a fresh test database (`freshdb.sh`), then its
   Opus review at high. Review diff: from the step's `base` in `autobuild/state.json`.
4. T13DS10: the start counts in `autobuild/checks/t13d-kpi-compare.mjs` must be main's at the
   last merge (DECISIONS, 21 December). T13DS11: `docs/ARCHITECTURE.md` must say that grounds
   include the records behind `totals`.
5. Close by `autobuild/COORDINATION.md` on main (one merge of main, pull request, GitHub green,
   "ready to merge" to chain B, then wait for the lane).

## The two scripts (they lived in the session's scratchpad)

- `closegate.mjs`: runs exactly the gate's commands, `pnpm verify` without the 1,000 s limit (owner
  rule of 18 December), and writes the gate result only if every one exits 0.
- `freshdb.sh`: drops and rebuilds the LOCAL test database `erp_test`; refuses while it is in use.
