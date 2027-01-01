# TS7C: hand-over (1 January 2027, parked by board order 1343)

Branch `claude/final-build-ts7c-e` (it takes the place of `claude/final-build-ts7c-f`). No pull request is open. Nobody runs this track now. Work goes on from 5 January (chains A, C, D) or 7 January 21:00 UTC (chain E's account).

## Where it stands

- **9 of 20 steps are closed**: TS7CS01, 02a, 03, 04, 08, 09a, 09c, 09b, 09d. Open, in this order: TS7CS02b, 05a, 05c, 05b, 06, 07, 10, 11, 12, 13, 14. No step is begun; the run is paused at **stop 2** of autobuild/steps/ORCHESTRATOR_NOTES.md.
- **Main 20ffb91152 (with TS6B and TS7B) is merged**: merge commit 3f5f5046d0, repairs up to 886bdce9ca. Main itself was merged instead of TS6B's head, as the chain session ordered. Facts: autobuild/reports/TS7C-merge-2-notes.md.
- **The join has its independent review on Fable** (autobuild/reports/TS7C-merge-2.md): no fault of tenant isolation found; findings M1 to M6 are repaired (up to 5c080d02cf, autobuild/reports/TS7C-merge-2-repairs.md) and were looked at again by the same reviewer: the join may stand.
- **Two findings of the second look are open**, M7 (medium) and M8 (low), see below. Both fail closed and cost availability, not isolation. Nothing stores a standby credential yet but tests, so nothing reaches them today.
- No finding was withheld from the files.

## DUE: one whole `pnpm verify`

**No full `pnpm verify` has run on the joined tree, neither here nor on GitHub.** Nobody may report a step before it ended with exit 0. Also not run since the merge: browser suites, `test:split`, K1 to K6. Not run since the repairs of M1 to M6: the rest of packages/db, packages/server, packages/server-admin, the contract suites, `test:replica`, the acceptance suites.
What ran with slow tests on, after the repairs: 3,015 passed, 0 failed, 3 skipped by their own conditions; typecheck, lint and check exit 0.

## What the next builder does first

1. Own branch from this head; `"branch"` in autobuild/plan.json names it (`takeover` pulls from it); `node autobuild/ab.mjs takeover`, own check-in, `watchdog <id>`, `lean on`. In a new container: `git fetch --unshallow origin`, `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`.
2. Repair M7 and M8 (Opus, high), small and in one place:
   - M7: in a disaster, a `dispatch` or `backup` credential of the standby that is present but wrong leaves the whole database out of the switch. Leave such a credential behind like one that does not open, name it in the plan and the report, and switch the database. `client`, `admin`, `migrator` and `replicator` keep stopping it.
   - M8: `alter role ... set role` shows only at the swap, when the old side is fenced already. `standbyRoleProblems` refuses a login role with `role` or `session_authorization` among its settings, so that the check names it before the fence.
   They change what a switch moves into the registry: an independent look at the diff, Fable by COORDINATION.md section 13 (ask the chain session first).
3. The whole `pnpm verify` that is due. Then stop 2, item 8: `resume`, commit and push state.json, `next`: it issues TS7CS02b. Do not merge main again before that; the notes put the next merge at the closing.

## For TS7CS02b (the briefs against the code)

- **TS6B-F49** (medium, autobuild/FINDINGS.md, addressed to this track): after a switch with the `STANDBY_*` secrets removed and the migrator's URL unchanged, the release migrates and checks the fenced old primary. Nothing was done for it. It belongs into the brief of TS7CS05b, with a test.
- "Names later briefs get wrong" in TS7C-merge-2-notes.md. The one that matters: seam 1 asks for one transaction for both reseals, main has two on purpose, one per key ring (`resealCredentials`, `resealDispatchCredentials`).
- Interims that stand until their step: `standby:migrate --all` refuses a registry database with a sealed standby (TS7CS05b); `pnpm db:migrate --all` without `STANDBY_URLS` migrates a registry primary before its sealed standby (TS7CS05a); `ensureDatabaseRoles` refuses a migrator in `pg_signal_backend` (TS7CS06); `pnpm db:create --remove` does not know a live standby (TS7CS07).
- No suite of tools/accept/suites.json and none of CI names the slow files of packages/db/test/registry (TS7CS13).

## Traps

- `pnpm accept:run --help` ignores `--help` and starts a real acceptance run.
- autobuild/steps/ holds 50 files of TUI02 and TUI09 that main has there: taken out here, they would be deleted in main later.
- The owner's answer on the standby copy (orders 990 point 4 and 991): prepared now, switched on at around 100 customers; AWS is not connected. Everything stays off and is proven against local stand-ins.
- Stops 3, 4 and 5 of ORCHESTRATOR_NOTES.md hold as written. Its branch name `claude/final-build-ts7c` is out of date, and so is the sentence that the rule for models is not in this checkout.
