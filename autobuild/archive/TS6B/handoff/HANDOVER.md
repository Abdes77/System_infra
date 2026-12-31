# TS6B: hand-over (30 December 2026, 17:40 UTC, stopped by order 1206)

Branch `claude/final-build-ts6b-f-a`, draft pull request 303 (it takes the place of chain F's branch `claude/final-build-ts6b-f`). Nobody runs this track now; whoever takes it over may start at once. TS7C and TS6E wait for it, and North America cannot open without it.

## Where it stands

- **24 of 26 steps are done and reviewed**, TS6BS01 to TS6BS14e. No product code is left to write.
- **TS6BS15a (acceptance) is built and its report is written, but its gate has not passed as a whole.** It was stopped half way, at the first split run. In that gate these passed: `fullrun`, K1, K2, `suites`, `e2e-gate --reviewed`, `frozen`, `tests` (461), `floor`, `kpi-log`. The rest passed by hand on the same code the same afternoon, outside the gate: the first split run (232 files, 858 s), the second (54 files), `static`.
- TS6BS15 stands as blocked in the state and is not in the plan any more: TS6BS15a took its place, TS6BS16a that of TS6BS16. Why: docs/DECISIONS.md, the last TS6BS15 lines. No reading was at fault.
- **TS6BS16a (documents) has not begun.** Its brief is up to date.
- Main is joined up to 0a1f28e748 (322, 324 and bundle 17, 326, are not).

## The green run

GitHub's run **52764723614** on **ba836a421a**: every job green but `migrate` and `deploy`, which are skipped. `tests (3)` was red first, by time in main's packages/inbox-widget-client/test/attacks.test.ts, and green on its one re-run. Since that commit only `autobuild/` and `docs/` changed. **The final tree, with the documents and the next merge of main, needs a run of its own.**

## Next commands

1. `node autobuild/ab.mjs takeover`, `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs gate --wait 540`, again and again while it says `running` (about 35 minutes, nothing beside it; unset `NEON_API_KEY`). **Start no builder for TS6BS15a**: its report is in the tree. **Do not run `next` before that gate**, and merge no main before it: a merge makes every reading of the acceptance old.
2. `node autobuild/ab.mjs next`: TS6BS16a, builder and review as it prints.
3. The closing: autobuild/steps/ORCHESTRATOR_NOTES.md, "Closing: at the head of the lane", items 1 to 10, with autobuild/CHAIN.md, step 6. In short: `ab.mjs finish`; the run into autobuild/archive/TS6B; the finished lines of TS6BS16a's report into autobuild/FINDINGS.md; the TS6B line of autobuild/FABLE_OWED.md closed; main merged with an independent review; packages/server-admin/test/lifecycle/stack.slow.test.ts and the `tests` command of TS6BS15a once more; `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`; the text of pull request 303 written anew (it is still a draft text); GitHub's run green on the last head.
4. Message to the chain session that lands it (keeper by order 1206): head, text, deploy lines.

## Deploy lines (not deployed anywhere; look once more at the closing)

- Migrations before the new code, all additive: platform 3010, 3011, 3012, 3013, 3014, 3016, 3115; tenant 3011. Before 3115 the query of autobuild/reports/TS6BS13b.md for ids that break it, on the hosted platform database.
- Variables: `DATABASE_DISPATCH_SECRET_KEYS` in the two job workers and on the operator's machine only, in no web project (the deploy refuses it there), and only before the first sealed `dispatch` credential of a hosted database. `DISPATCH_TENANT_DATABASE_URL` stays in the projects until go-live. The GitHub Actions secret `DATABASE_SECRET_KEYS` is asked for in docs/HUMAN_TODO.md, TS6A-1.
- The jobs `migrate` and `deploy` now look at every database with `pnpm db:versions --gate`.
- `NEON_API_KEY` only for `pnpm db:create --host neon`, on the operator's machine.

## Said openly in the pull request

- `test:e2e`: missed on time, never a pass. Stopped at 2,400 s, reached test 255, no failure in the recorded end; whether an earlier test failed cannot be seen from it. GitHub's browser (1) to (3) prove the tests. Decided by chain A, 30 December, 15:09 UTC. `tools/accept/run.mjs --floor` ends with 1 for it.
- K1 (4,917 cases, 0 failed) and K2 (26,275) missed the limit of their suite; the complete runs passed. K3 to K6 are at target and worse than some earlier readings (table in autobuild/reports/TS6BS15a.md).
- `migrate-all` and `hosts` stand outside the core list of the acceptance run, for want of room; afterwards nothing runs their slow files by itself.
- "packages/db/test/contract/sql-isolation.test.ts: not verified in split mode (fails by time there on main too, TS6A-F5)"; packages/server/test/isolation/not-compared.test.ts likewise (TS6B-F28).
- The security review on Fable read head 52f643df09: 0 critical, high or medium, 6 low, five repaired, F5 (runbook, `db:create`) is TS6BS16a's. Its list "Not checked" goes into the text in full, and what came after that head had no such reading.
- `pnpm test:live neon` was not run.

## Open findings

- North America stays closed by `OPENING_WAITS_FOR` (tools/regions/set.mjs, six names; `TS6B-F26`, medium, came in today: Stripe's events about advertising money of another region are dropped).
- `TS6B-F13` to `F18`, `F22` to `F24`, `F26` to `F29` in autobuild/FINDINGS.md. F27, F28 and F29 are tests of main, for the keeper.

## Traps

- Merge main **only between two steps**, with the run paused, until the repaired `ab.mjs` is in main (orders 1199 and 1203): otherwise the runner puts files back.
- After the merge look at `git diff --stat origin/main HEAD -- autobuild/archive`: only TS6B's own files may differ (order 1205).
- `ab.mjs next` deletes the report of the step it issues. Plan, briefs and ts6b-checks.mjs are changed only while no step is issued.
- A short database suite right after K1 or K2 pays for the clean-up of their tenants and can be stopped by its limit for that alone.
- A push that changes only records starts no run; a red `verify` or `e2e` of a cancelled run means nothing.
