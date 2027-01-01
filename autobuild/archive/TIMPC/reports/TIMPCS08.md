STATUS: DONE

# TIMPCS08 · Harden: the independent rights review

I built or reviewed no earlier step of this track. The Fable review (`autobuild/reports/TIMPC.fable-review.md`) stands; this step repairs its findings, tests what it found untested and tries what it could only read. No trial found a way past a right or into another workspace, project or hidden thing. One small new fault was found and repaired (finding 4), and one statement of the review turned out wrong (finding 2).

Verify: github

## Findings:

1. **A done undo that does not say what it kept (low): repaired.** `keptSome` in `packages/server/src/intake/setup-settle.ts`: without `counts.undo.kept` the load stands and `undo` and `revert` say `records_kept` (D37). `kept: {}` says that nothing was kept.
   Changed expectation in `setup-revert.test.ts`: the test held that a done undo with counts `{}` opens the way back. That is the finding itself, so it is gone; new test "load stands: when an undo that is done does not say what it kept". The other undo tests of that file now give `kept: {}`, so each still tests its own condition.
2. **Records of another project, by hand or by API (low): no change, as the brief says.** A known limit in docs/ARCHITECTURE.md, at the way back of `intake.setup`.
   The review says that publishing the later version again brings type and records back. I tried it: nothing is deleted, but for a *new record type* a member is refused (`VALIDATION`, `exceeds_own_rights`), because no role has a rule for the type then. By the code only the staff's rollback (`tenantConfig.rollback`) can; I did not run that one. The limit is written down that way.
3. **Source info joined before any cut (low): repaired.** `setup-wishes.ts` reads only the columns the plan uses, tidies labels and computes label keys once per column, and keeps the options the plan names, wherever they stand, plus 750 others. What is left out counts in `passedOver`.

   `wishesOf` alone, in ms:

   | Input | Before | After |
   | --- | --- | --- |
   | 200 fields on one column of 10,000 options | 2,888 | 52 |
   | 500 fields on one column of 10,000 options | 6,297 | 87 |
   | 200 fields, 40 labels of 100,000 characters | 12,162 | 56 |
   | 3,700 fields, 1,000 options | 5,407 | 450 |
   | 200 fields, 10,000 stages | 2,621 | 89 |
   | 10,000 plain fields | 61 | 60 |

   Whole requests at the limits, through the API, after the repair (slowest seen of `propose`, `get`, `save`, `ops`): 20,000 options and 10,000 items 974 ms; 500 wishes of about 1 MiB 1,043 ms; 498 fields of one name against 300 live fields of 180 options 1,945 ms, so just under 2 s; 100 pipelines of 100 stages in 3 tables 1,208 ms. These came from a measuring test that is not kept.
   Below the cap old and new code gave equal wishes in 12,000 random comparisons.
4. **New, low: an id `__proto__` in a column that holds ids: repaired.** zod's `z.record` drops that key on the way in and out, so the option was open, no answer showed it and nobody could name it: `ops` said `names_open` for ever. It is now taken as the option's name. No prototype pollution anywhere.

`builder.rollback` (item 7): `undo` has `expectedVersion`, the published version it was computed on when `next` is `rollback`, else null. The contract's text tells the client to send it; `takeBack` does and looks again after `stale_base`.

## Done when

- **Every finding repaired with a test, or explained**: above. Each repair's test fails without it, see `Trials:`.
- **`node autobuild/steps/timpc-checks.mjs cases 53 54 55 56 57 58`**: `timpc-checks cases ok`, exit 0, 43 s.
- **`pnpm test packages/server/test/intake/`**: `Test Files 124 passed (124)`, `Tests 7257 passed (7257)`, exit 0, 704 s.
- **`pnpm test packages/server/test/intake-setup packages/server/test/isolation/intake.test.ts`**: `Test Files 13 passed (13)`, `Tests 392 passed (392)`, exit 0, 89 s. It ran after the one above.
- **`pnpm kpi:k1 --gate`**: `K1: 0 leaks (4974 cases, 0 failed; tenant tables covered 165 of 165; tenant procedures covered 366 of 366; tenant jobs covered 83 of 83)`, exit 0, 327 s.
- **`pnpm kpi:k2 --gate`**: `K2: 100% (26275 of 26275 matrix cases pass, 0 fail ...)`, exit 0, 120 s.
- **`node autobuild/steps/timpc-checks.mjs static`**, last: typecheck exit 0 in 87 s, lint exit 0 in 68 s, check exit 0 in 194 s, `timpc-checks static ok`.
- Besides: `pnpm exec vitest run packages/server-admin/test/restore/intake-setup.test.ts`: `Tests 3 passed (3)`. The commands above do not include this file.
- Pruned before the first run and before the second test run, K1 and K2 with `tools/db/prune-test-tenants.mjs --all` (exit 0 each time; the first deleted 1,539 closed tenants). It deletes closed tenants only; my extra call to close the active ones at once was refused (an age of 0 minutes is not allowed), so those were left to vitest's own set-up, which closes stale ones.

## Trials:

One condition taken out at a time by a script, the named test files run, the code put back. The source files were compared with their saved copies afterwards.

| Taken out | Failed | One of them |
| --- | --- | --- |
| owner condition (`projectOfOwner`) | 6 | TIMPS1 case 1, for all six `intake.setup.*` |
| revision in `save` / `ops` / `settle` / `revert` | 1 / 1 / 2 / 1 | "refused for another revision ..." of each file; case 56 for `settle` |
| plan version in `propose` / `save` / `ops` / `settle` | 1 / 1 / 1 / 1 | the "refused" test of each file |
| rights before draft | 8 | "the draft is read only for a person who has them, and only when there are operations" |
| kind at settling | 1 | case 56, same id but another kind |
| field type and record type at settling | 1 | case 56, same id but another type |
| visibility filter | 12 | "a read-only field is refused as an unknown one" |
| `logo` kind | 1 | "the logo must be a file of kind `logo`" |
| logo not removed / logo `clean` | 1 / 1 | new: "a logo that was removed since, or is not known to be clean" |
| `ops` in a preview as roles | 1 | "a preview that is read-only or as other roles is not allowed" |
| staff id in the audit entry | 1 | new: support session, the whole way |
| owner condition, in a support session | 1 | new: support in the name of a colleague |
| finding 1 | 1 | new: "when an undo that is done does not say what it kept" |
| the client sends `expectedVersion` | 1 | new: "publishes between the answer and the call" |
| `expectedVersion` is the published version | 34 | the way back tests |
| finding 3, whole old file | 2 | the timing tests: 5.7 s and 34 s, limit 2 s |
| finding 3: the cap / options the plan names / told in `passedOver` | 1 / 2 / 4 | the "limits:" tests |
| finding 4 | 1 | "leaves no name open that nobody could give" |

- The seven conditions of point 9 all had a test already. The cap of 750 had none at first (0 failed); "reads no more of a list than its wishes can take" was added for it.
- The restore test had no condition taken out: it found nothing to repair, and this step added no code it guards.

## Examined:

"Review" means the Fable review's answer stands; I did not go through it again.

1. Role updates: review (its 1 to 4). K2 whole.
2. `ops`: review (5 to 8). Tried: rights before draft; preview as other roles, now tested.
3. What is hidden: review (9). Tried: the visibility filter.
4. `settle` and `revert`: review (10 to 12), findings 1 and 2. Tried: revision, plan version, kind and type; a colleague who publishes before the rollback is told apart now.
5. Settings and look: review (13, 14). A removed, `scanning` or `infected` logo is refused as an unknown file, now tested.
6. The table: review (18). Restore tried for all three moments. Before the proposal: no set-up, the way begins anew and can be taken back. Between publishing and settling: the old revision is refused, a new proposal publishes nothing twice and settles. After settling: still settled. In the last two the way back is closed (`later_version`), since the restore publishes a new version. Nothing to repair.
7. Previews: review (15, 19). A support session goes the whole way with the person's rights and no others; each audit entry has the person and the member of staff and no label.
8. Hostile source info: findings 3 and 4. `intake-setup/match.ts` read whole and run 932 times with random input up to 490 fields against 300 live ones: slowest 232 ms, matching again changed nothing, no fault found.
9. Trials: above.
10. Frozen files: the track's diff against main and this step's changes touch no `builder.ts`, `publishing.ts`, `docs/contracts`, `test/contract`, `packages/records` or `packages/permissions`.
11. Names that are only ids: review (20); finding 4 is the one gap found.
12. What a profile leaves out: review (21).
13. How a load ends: review (22); finding 1 is the undo's side of it.

## For the chain session:

The review's section "Clash with other tracks", as it is:

- **TIMPS2** (undo job, not built): `isStanding` trusts `counts.undo.kept` of the `done` undo run that the load's `undone_by_run_id` names. TIMPS2 must (a) always write `counts.undo.kept` in the commit that ends an undo, and (b) make it the total of the load's ledger rows in state `kept`, including those an earlier failed or cancelled undo kept. Reasons other than `gone` with a count other than 0 hold the round; a new reason for records that are no longer there must be named `gone` or added in `keptSome`. Since this step, leaving out (a) blocks the way back (`records_kept`) instead of opening it; leaving out (b) still opens it wrongly.
- **TIMPSC** rewrites `savePlan` (`checked` becomes `PlanPart[]`, new `leavesOpen`, `leftByPerson`, `settledNow(…, own.leaves, was.settled)`, `isListKept`). This track adds `setup` to the same function and writes `setup ? was.checks : checks`. The merge conflicts there and needs a decision by hand: a set-up's save is neither a turn nor an end, so it runs as "the person's" through `settledNow`, and every table and column whose target changes from new to published is recorded in `plan_settled` as settled by the person; with TIMPSC it also runs through `leftByPerson`, and `toAsk` may be emptied or kept by its rules. Not a matter of rights; the audit entry of `setup.settle` then says `settled: n`.
- **TIMPS** rewrites `sweepRemoved` in `jobs/intake-sweep.ts`. This track's line `deleteRows(tx, 'intake_setup', …)` must survive the merge: the table has no foreign key, so without it the row of a removed project stays for good, with labels from the customer's file. `sweep.test.ts` ("… the set-up goes with the last, not before") shows it.
- **TIMPVW** is the first to write `intake_source_info`; with it finding 3 would have been reachable. Its fields are bounded at 500 an object, its options and labels are not.
- `IntakeConflictError(reason, fields?)`: every other branch constructs it with one argument. No clash.
- Run kinds are the same list in all branches. `holdOn` counts `load` and `changes` only; if `people`, `files` or `extract` come to write records into a record type by themselves, they must be added there.
- One-line conflicts, harmless: `export const intake = { … }` in the two `intake/index.ts`, and `assistant/rules/intake.ts`. Migration numbers do not meet (this track 4010, TIMPS2 4007).
- `origin/main` has moved past the merge-base the review read against.

From this step:

- **Renamed test** (`tools/test/count-baseline.json` not touched), in `packages/server/test/intake/setup-ops.test.ts`: "rights: a read-only preview is not allowed, whatever the person may do" is now "rights: a preview that is read-only or as other roles is not allowed, whatever the person may do".
- **New test files**: `packages/server/test/intake/setup-support.test.ts`, `packages/server-admin/test/restore/intake-setup.test.ts`.
- **A screen for the way back** must send `expectedVersion` with `toVersion`. A rollback sent twice after a lost answer is now refused with `stale_base`, where it published a second time before.

Rule 14: nothing searched outside the repository. The step is about our own set-up, matching and rights. Used from here: the test client `setup-client.ts`, `supportSession` of the device tests, the restore kit of `server-admin`.

Deviations:
- **What the cap leaves out is told in `passedOver`, not in `more`.** `more` promises a further round, and no round brings these options. `passedOver` already counted options without room. An option the field already has can be among those counted.
- **The restore test has a small client of its own.** `setup-client.ts` pulls in `isolation/world.ts`, which does not pass the typecheck `server-admin` runs over its tests.
- No case in `packages/server/test/isolation/intake-setup-cases/` changed.
- `autobuild/kpi.json` was written by K1 and K2. `autobuild/state.json` was changed before I began and is not mine.
- Six lines in `docs/DECISIONS.md`, at the end of the TIMPC section.

Skipped: none. No live call belongs to this step.
