# TUP5S07 · Review: the sweep and forgetting

One serious fault in the sweep, repaired with a test. Two behaviours that `docs/DECISIONS.md` promises had no case that proves them; both have one now. Because a file under `src` changed, the full verify ran again.

## Found

1. **Serious, fixed.** `packages/server/src/personal/sweep.ts`: for someone gone more than 30 days, `forgetBatches` was called outside any `try`. A part whose `forget` threw (for example a count that differs) ended the whole run at once: users already finished were not stamped, nobody behind was swept, and the failing user, never stamped, came first again at every try and every day. One broken leaver would have stopped the sweep of the workspace for good. The brief says "One user whose part throws does not stop the others", and the step's own decision says that only an unreadable membership ends the run at once. Now `forgetGone` notes the failure like one of `sweepParts`: the batch is rolled back, the user stays unstamped, the walk goes on, the finished are stamped, the run throws at its end. A cut-off run and a `TenantBusyError` are still thrown on. The new case `sweep: a part that cannot forget one leaver stops neither the others nor the stamp` was red before the change.
2. **Missing case, added.** That forgotten users count among the 200 and as progress for `again` was proved by nothing: two faults planted there stayed green. New case `sweep: 201 users to forget take two runs: whoever was forgotten counts as finished`.
3. **Missing case, added.** That `gone_since` is cleared before the access is read was proved by nothing: the fault stayed green. New case `sweep: a user who is back is no longer gone, also when their access cannot be read`.

`docs/DECISIONS.md` has one new line, `- TUP5S07 (review):`, for point 1. No existing test was changed. No frozen contract file and no path of the protect list was changed.

Seen and left as it is:

- In a workspace that is not set up, the run ends `done` at the first member, as the brief says. A failure noted before that member is then neither thrown nor logged. With the change of point 1 this includes a leaver whose `forget` threw, which used to end the run by a throw.
- The log line of a failed forgetting says `forget` and the kind of error, not which part it was.

## What was run

Ran: `cases packages/server/test/personal/sweep.test.ts 'sweep=18'` 34 passed before my change, 37 passed after it; `cases packages/server/test/personal/forget.test.ts 'forget=9'` 14 passed; `cases packages/server/test/personal/sweep-quiet.test.ts 'quiet sweep=3'` 3 passed; `ERP_CONTRACT=1 pnpm exec vitest run packages/server/test/isolation/jobs.test.ts` 73 passed, with the case `tenant job personal.sweep:`; `pnpm test packages/server/test/background packages/jobs/test/schedules.test.ts` 163 passed, 1 skipped (not of this step); `tup5-checks.mjs surface` ok; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` each ok; the full `pnpm verify`, alone, after the last change of a source file: 90672 passed, 63 skipped.

Verify: exit 0 in 2585 s

Planted: 21 faults, one at a time, each run against sweep.test.ts and forget.test.ts. The brief's eleven, all red: count of `forget` not compared (`forget: a count that differs throws ...`); user dropped from the deletion of the row, with and without its own count check (`forget: every row of the user in batches, and none of a colleague`, `sweep: gone for 29 days ...`); an error of `tenantMember` taken as "no member" (`sweep: a membership that cannot be read ...`); `configVersion` 0 let through (`sweep: a tenant that is not set up ...`); second reading of membership left out (`sweep: a user who is back between the mark and the deletion ...`); user id in the audit detail of a mark (`sweep: undisturbed, one run makes every change ...`) and of a forgetting (`forget: the log says that an erasure forgot ...`); failed user stamped (`sweep: a part that throws for one user ...`); lock of the final transaction left out (`forget: a write that waits on the lock ...`); second `forget` inside it left out (`forget: a write exactly between the last empty reading ...`); `again` without a stamp (`sweep: a run that stamped nobody throws ...`); cursor left out (`sweep: 201 users of whom the first 200 fail ...`). My own, red at once: failures counted among the 200, `gone_since` moved at each sweep, tenant check of `forgetPersonalIn` left out, busy tenant taken as a failure, a leaver's failure not caught. My own, green at first and red after the added cases: forgotten users not counted as progress, forgotten users not counted among the 200, "back" noted only after the access was read.

Each fault was taken back after its run; checksums of `packages/server/src/personal/*.ts` were the same before and after. Two of the 21 are variants (the deletion of the row, the audit detail), so the brief's eleven are 13 runs.

## Who calls what

Callers: `sweepRun` is called by the handler in jobs/personal-sweep.ts only; `registerPersonalSweepJob` by `registerServerJobs`; `forgetBatches` by `forgetPersonal` and by `forgetGone` of sweep.ts; `forgetPersonal` and `forgetPersonalIn` are exported from packages/server/src/index.ts and have no caller in the product yet (T12I); `personalBatch` by sweep.ts and forget.ts; `sweepPage`, `stampSwept` and `sweepUser` of makers.ts by sweep.ts only; `forgetUser` by forget.ts only. `sweepPage` in file-jobs.ts and assistant-files-sweep.ts and `SWEEP_BUDGET_MS` in lifecycle-sweep.ts are other things of the same name.

Read: whole: sweep.ts, forget.ts, batch.ts, makers.ts and parts.ts of packages/server/src/personal, jobs/personal-sweep.ts, packages/db/src/personal.ts, notifications/recipient.ts, auth/members.ts, jobs/ai-conversations-expire.ts, the migration 4700_personal_users.sql, sweep.test.ts, forget.test.ts, sweep-quiet.test.ts, sweep-support.ts and isolation-jobs/personal.ts. In part: packages/jobs/src/run.ts and report.ts, packages/config/src/personal/limits.ts, autobuild/SPEC.md (Q47.9, Q47.10). Not read: packages/server-admin/src/restore, the four files under `parts/`.

`makers.ts` line by line: the order of the walk and the condition of its cursor agree, also for never swept users; `swept_at` goes through text with its offset, so no digit is lost; both statements name the tenant; the stamp locks in one order. No fault found.

## The two questions of the brief

- **Removed, and invited again on day 30.** Membership is read twice, the second time right before the deletion. Whoever is a member by then keeps everything, and the date is cleared (tested). Whoever comes back after the first batch of a forgetting loses what was there, and what they make until its last transaction; a forgetting cut off by the time asks for the membership again in the next run. Someone who came back and left again between two daily sweeps is not noticed, so the first date goes on counting.
- **A tenant restored to a day before a forgetting.** By reading, not tested: rows and the `personal_users` row of that day come back, and the next sweep notes the person as gone or finds the old date and forgets them. Erasures have to be repeated by T12I with `forgetPersonalIn`; nothing does that yet. A person who was gone on the restored day, came back since and left again has the old date and may be forgotten before 30 days of the second absence are over.
