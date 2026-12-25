# Hand-over of track TSI1, 25 December 2026, 16:40 UTC (parked at 95 % of the account's week)

Part 44, "every automation as numbered versions". Branch `claude/final-build-tsi1-a-e` (a copy of chain A's `claude/final-build-tsi1-a`; push only to the copy). Chain session of chain E: `session_01LiNex3EWvEKm6pVDSwp3dq`; report only to it, never to `@parent`. It wakes the track after the reset, Thursday 31 December, about 21:10 UTC. If the board gives the track to another chain before that, this session pushes nothing more.

## Where it stands

- **15 of 17 steps closed, reviewed and pushed**: S02 to S12, S12a, S10a, S10b, S10c. Main 1d977f9e2b is merged (cd8c548920) and the merge is reviewed (`autobuild/reports/TSI1.merge.md`, `TSI1.merge.review.md`).
- **S13 (acceptance) is not met: the full `pnpm verify` is red**, exit 1 in 3,778 s, 116,281 passed, 1 failed. Not chance: it failed alone and in a second full run too (that run was stopped).
- Then S14 (documents), the closing, the pull request (the chain session opens it).

## The one red test, and its repair

`packages/server-admin/test/experiments/tick.test.ts`, "is one of the tick, after the rules, with its steps in the order of the design" (line 152). The test came with main and compares the whole list of the fleet tick's parts. This track adds the part `automations`, between `credits` and `health`. The merge missed the list, because main's test and our part lie in different files; the merge's test run did not name `packages/server-admin/test/experiments`.
Repair: add `'automations',` after `'credits',` in that list, as S05 did in `test/playbooks/work.test.ts`. It is a list that rightly grows; nothing is loosened. Before that, look for the same kind of list in tests main has brought since.

## What the acceptance measured (on 8f956338c7, all met)

K1 4,052 cases, 0 failed (206 s); K2 23,864 of 23,864 (82 s); K4 0 failed of 5,113; `check:selftest` passed; `test:e2e` 218 passed in 2,313 s; KSI5-pick p95 4.43 ms (at most 10); KSI11 0 of 1,007; KSI3-units 500 of 500; KSI9, unreadable and builds passed; browser 20.9 s of 60.
**These readings are not in the logs**: they hold for exactly that code, and the repair changes it. They are kept in `autobuild/failed/TSI1S13.readings.patch` for comparison only. S13 measures all of it again.

## How to go on, in this order

1. `pg_ctlcluster 16 main start`; in a new container `pnpm install --frozen-lockfile && pnpm db:setup && pnpm db:migrate`. Switch the check-in on again: `trig_01CWv2nDqLCDkWEQTEYgLF5L` (`update_trigger`, enabled true); a new session makes its own and runs `node autobuild/ab.mjs takeover --lean`.
2. **While the run is still paused**: the repair above, by one builder on Opus, with `node autobuild/steps/tsi1-checks.mjs tests packages/server-admin/test/experiments packages/server-admin/test/playbooks packages/server-admin/test/revenue packages/server-admin/test/fleet`, then commit and push. S13 may not change `packages/`.
3. **The two owed reviews on Fable, before anything is measured** (they may change code): `autobuild/FABLE_OWED.md`, "Track TSI1": S11 with the merge (isolation), S12a (a guard of part 44). Only while the account's Fable meter is under 70 %: `list_events` of this session, kinds `["rate_limit_event"]`, `usageScopes`. Each by an agent that did not see the work; mark the line as done with its report.
4. Main has moved since 1d977f9e2b. Ask the chain session whether it is merged now, before S13 (then S13's numbers are those of the closing), or only at the head of the lane.
5. `node autobuild/ab.mjs resume`, `next`: S13 is issued anew, with a clean tree. Then S14, whose brief already holds the decisions of 24 and 25 December. Then `autobuild/CHAIN.md`, step 6, and 'ready' to the chain session with the real results.

`autobuild/PLAN_NOTES.md` ("Actions you must take") holds the models, the merge and the closing.

## Traps

- **A full `pnpm verify` takes about 63 minutes since the merge** (116,000 tests; 38 to 44 before). The case in `tools/db/prune-test-tenants.test.ts` passes its 120 s when some thousand test tenants are left: clear them first (`autobuild/steps/TSI1-common.md`).
- Never two vitest runs side by side. `vacuumdb --full` on `erp_test` without `-j`, and only while no test runs.
- `replan` is refused while a step is open.
- The script's commits carry the session line of the first session; that is its setting, not a second session at work.
- The repository is public (order 685): no attack steps of a fault that is still in main in a pushed text.
- Orders 432, 441 to 453, 477, 516, 723, 764 were followed at the merge. `defineJob({ account })`: see `TSI1.merge.md` for whether main had it; the wanted value of `automations.results` is `waits`.

## For TSI2 and TSI3

S14's brief holds them: the decision on design 5.4 and three facts of part 43 about modes. From S10's review: who may grant the feature `automations.trials` should be held as tightly as `automations.manage`.
