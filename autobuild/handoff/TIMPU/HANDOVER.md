# TIMPU: hand-over

Track TIMPU (chain D): documents in the intake. Branch `claude/final-build-timpu`, no pull request. Written 30 December 2026, 20:40 UTC.
The track rests for the week's usage limit until the chain session wakes it (Tuesday 5 January 2027, 21:03 UTC).

## Closed (3 of 16)

TIMPUS01a, TIMPUS01b, TIMPUS02. Main `44b7b2e62c` is merged (`82aaa0e68e`).

## Half done: TIMPUS03a

- Built, whole verify exit 0 in 3,754 s, gate passed, committed: `5aba05cd3b`.
- Reviewed (Opus, high): two problems repaired, six new test cases. The repairs are NOT committed as code: they stand in the working tree of the track's
  session and in `TIMPUS03a.review.patch` beside this file (the review's report is in it). The run is in the phase "review" of this step, issued, not judged by the gate.
- The whole verify on the repairs was red twice, each time in other files, none of them changed by this track:
  1. `packages/jobs/test/sleep-others.test.ts`, "sleep-drain-due": `[0, 2]` for `[1, 1]`. Green alone (16 of 16) and in the second run. This step adds the field `deadline`
     to `packages/jobs/src/{registry,run}.ts`; the builder's run was green with it.
  2. `packages/db/test/door-marks.test.ts` ("door_clean skips a row that is locked") and `packages/server/test/portal/quota.test.ts` (attacks 20 and 21): three tests at the limit of 5,000 ms.
     Not run alone afterwards. All three wait for locks of the database; one common cause is a guess, not shown.
- `timpu-gate.mjs again` is used up for this attempt.

## Next

1. Look whether main has a repair for the three files. Do not merge main while the step is open: the gate would delete `autobuild/plan.json` until `ab.mjs` is repaired (order 1199).
2. `node autobuild/ab.mjs gate --wait 540`: it counts this review try as failed for the red run and issues the second try. Then its agent, `timpu-gate.mjs wait TIMPUS03a`, and
   `ab.mjs pause "<reason>"` before the gate that closes the step.
3. At that boundary, while nothing is open: merge main, then correct two briefs, `resume`, `replan`:
   - `autobuild/steps/TIMPU-common.md`, "Marked text": `bodies_differ` does not forbid a table. It is a notice for the whole message, honest e-mails with a table get it too
     (`docs/DECISIONS.md`, TIMPU1S16), and it marks no line. The table stays and the person is told (TIMPUS11 shows it).
   - `autobuild/steps/TIMPUS11.md`: the contract of TIMPS is stable: `packages/api-contract/src/contract/intake/{preview,load,report}.ts` on `claude/final-build-timps`, `f8d3c62224`. `load.start`
     refuses with `CONFLICT` and always all three lists under `missing`; tables are named by key; `report.get` answers any run of the project; each page of `report.skipped` is a whole CSV file of one table.
4. Then TIMPUS03b. TIMPUS10 needs TIMPUR in main, TIMPUS11 needs TIMPS: pause before TIMPUS10 when neither is there.

## Owed

- To the last report: a hosted server without a worker gives a job 12 s and reads no document (`reader_no_time`). A worker has to run before `intake.documents` is switched on.
- `ab.mjs` holds the name of the session that runs the build. In a new container: fetch the branch, `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`, `node autobuild/ab.mjs takeover`, `next`,
  then `git apply autobuild/handoff/TIMPU/TIMPUS03a.review.patch` in place of a first review by an agent.
- This folder goes when the step is closed.
