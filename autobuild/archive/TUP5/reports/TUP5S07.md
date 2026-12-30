STATUS: DONE

# TUP5S07 · The sweep and forgetting

Built: the job `personal.sweep` (`packages/server/src/jobs/personal-sweep.ts`, queue `bulk`, feature `core`, daily, listed in `registerServerJobs()`), one run of it (`sweepRun` in `packages/server/src/personal/sweep.ts`), the walk and the stamp (`sweepPage`, `stampSwept` in `makers.ts`), `forgetPersonal` and `forgetPersonalIn` (`packages/server/src/personal/forget.ts`, exported from `@erp/server`), and the one form of a batch (`packages/server/src/personal/batch.ts`). The parts are still empty; the head of `sweep` in `parts.ts` got the sentence on judging once more and counting.

## Done when

1. `node autobuild/steps/tup5-checks.mjs cases packages/server/test/personal/sweep.test.ts 'sweep=18'`
   -> `tup5 cases: 34 cases of packages/server/test/personal/sweep.test.ts passed; sweep=18`
   `... cases packages/server/test/personal/forget.test.ts 'forget=9'`
   -> `tup5 cases: 14 cases of packages/server/test/personal/forget.test.ts passed; forget=9`
2. `... cases packages/server/test/personal/sweep-quiet.test.ts 'quiet sweep=3'`
   -> `tup5 cases: 3 cases of packages/server/test/personal/sweep-quiet.test.ts passed; quiet sweep=3`
3. `ERP_CONTRACT=1 pnpm exec vitest run packages/server/test/isolation/jobs.test.ts`
   -> `Tests 73 passed (73)`, with `tenant job personal.sweep: runs for A while B and C hold marked rows; ...`
4. `pnpm test packages/server/test/background packages/jobs/test/schedules.test.ts`
   -> `Test Files 19 passed (19)`, `Tests 163 passed | 1 skipped (164)`; the skipped case is not of this step
5. `node autobuild/steps/tup5-checks.mjs surface`
   -> `tup5 surface: 140 path(s) changed by this track since 640ee88df: none it must not touch, nothing deleted outside autobuild/, no new environment read`

Also run: all of `packages/server/test/personal` with `--sequence.shuffle` once (13 files, 167 of 167 passed); `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (each `verify: ok`).

Verify: exit 0 in 2438 s

Kill points: 10, one after each change of a run over one user of each kind (left, gone 31 days, back, member with things to clean). Killed after 1 (mark of who left), 2 to 5 (the batches of the forgetting: two with rows, the empty one, the last), 6 (mark of who is back), 7 (the empty batch of their part), 8 and 9 (batches of the member's part) and 10 (the stamp); run again, the end state was each time the one of an undisturbed run: left = noted and stamped, gone = no row and no thing, back = not gone and stamped, member = stamped with only the kept thing. The kill is a throw after the change has landed, after which nothing more can be written; no process was killed. Two and three runs at once end the same way.

Rule 14: nothing here is generic, so no package was searched for. Reused: `defineJob`, `defineSchedule`, `recipientAccess`, `tenantMember`, `platformApi().tenant_runtime`, `ownRows`, `markPersonal`, `commitChange`, `reportableError`; in the tests `scratchQueue`, `runSchedules`, `runJob`, `seedTenant`.

Faults planted one at a time in the finished code and restored (checksums of `packages/server/src/personal/*.ts` equal before and after); 17 of 17 went red:
- the count of `forget` not compared; the user dropped from the deletion of the row; an error of `memberOf` taken as "no member"; `configVersion` 0 let through; the second reading left out; a user id in the audit detail; a failed user stamped; the lock left out; the second `forget` under the lock left out; `again` without a stamp; the cursor left out;
- a row that appeared after the lock was asked for deleted; the runtime not asked; "back" not noted; a part begun after the time; a failure not thrown; the stamp without its users.

For the reviewer's two questions:
- Removed and invited again on day 30: membership is read twice, the second time right before the deletion. Whoever is back by then keeps everything and `gone_since` is cleared; whoever comes back after the forgetting began starts anew. There is no reading between the batches of one forgetting.
- A tenant restored to a day before a forgetting: the personal rows come back with their `personal_users` row of that day. The next sweep notes the person as gone, or finds the old date and forgets them again; an erasure is to be repeated in the swap by T12I with `forgetPersonalIn`. This follows from the code; no test restores a tenant.

Deviations:
- Two files the brief does not own: `packages/server/src/personal/batch.ts` (the form of a batch, used by sweep.ts, forget.ts and later the parts; in sweep.ts or forget.ts a part that imports it would close an import cycle through parts.ts) and `packages/server/test/personal/sweep-support.ts` (what the three test files share).
- `sweepRun` takes one more option for tests, `memberOf`, and the forgetting takes `parts` and `beforeLast`; the product passes none. Membership failures and "back in between" are tested through `memberOf`, not by breaking the sign-in store.
- The sweep calls `forgetBatches` of forget.ts, the body `forgetPersonal` wraps, because its changes go through `ctx.commit`, stop at the time of the run and carry the id `sweep`.
- Users who were forgotten count among the 200 and as "somebody" for `again`, though they have no row left to stamp. A run cut short by time that finished nobody throws even without a failure.
- A member whose access cannot be read by an error is passed like one with a null answer; only an unreadable membership ends the run at once. The reasons for these are in `docs/DECISIONS.md` (`- TUP5S07:`), as is the correction of "at most 200 and 60 s a run".

Not measured here: how long a run takes with 200 members and real parts (TUP5S08a). A run with 200 failing members and an empty access took about 1 s in the test.

Skipped: none.
