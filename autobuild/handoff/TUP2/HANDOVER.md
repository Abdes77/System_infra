# TUP2: hand-over, 1 January 2027, 03:05 UTC

Paused by board order 1343 (the usage left goes to going live), not by a fault. It goes on from Tuesday 5 January (chains A, C, D) or Thursday 7 January, 13:00 UTC (chain F). Branch `claude/final-build-tup2-f`. Draft pull request 363 is **closed** on purpose. Not in the lane. No agent, run or server of this track is going; its hourly check-in is deleted.

## Where the steps stand

| Step | State | Whole run, green |
| --- | --- | --- |
| S01, S02 | done, reviewed | here, exit 0 in 5,796 s |
| S03, S04, S04a | done, reviewed | GitHub 53046983129 on ab5ba47266, all 15 jobs, after one repeat of two parts that were red by main's own tests |
| S05 | done, reviewed | its build in the same run; **the review's repair of fields-sweep.ts (order of locks) came after it: in no whole run yet** |
| S06 | done, reviewed | **none yet** |
| S07 | built, reviewed (7 findings, all repaired, in the canary's test only); **last gate open**: it asks for the whole run of group TUP2S06 | **none yet** |
| S08, S09, S10 | not begun | |

`ab.mjs status` says 7 of 11 done and paused at the review of S07. No leak was found in the product by S07.

## Next

1. `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`. In another session: `node autobuild/ab.mjs takeover --lean`, then set a check-in. On a copy of the branch, `branch` in autobuild/plan.json names the copy.
2. **Do not review S07 again.** Its report autobuild/reports/TUP2S07.review.md is complete and its edits are committed by hand. `takeover` marks the review as not issued, so `next` prints it once more: start no agent for it. Not tried: how the gate then treats the edits already committed; for S05 the same way of committing by hand passed its gate, without a takeover.
3. The whole run of S05's repair, S06 and S07, alone on the machine (about 90 minutes): `setsid nohup node autobuild/steps/tup2-checks.mjs verify TUP2S06 >/dev/null 2>&1 &`. When autobuild/reports/TUP2S06.verify.md ends with `Ended: all green`: `node autobuild/steps/tup2-checks.mjs whole TUP2S06 TUP2S07`, then `ab.mjs resume`, then the gate. A gate without that proof costs a try.
4. S08. Then main, once, as a step of its own (TUP2S08a, below). Then S09 with the one review on Fable and S10: autobuild/steps/TUP2-TRACK.md says what is done by hand.
5. Closing: autobuild/CHAIN.md, step 6. The chain session allowed a pull request for the delivery (363 again or a new draft). This track never merges itself.

## The merge with main (TUP3 is in since 20ffb91152, TUP1 is not)

The chain session wants main taken once, when TUP1 is in too. This branch holds main 2efc83bb8f. Looked at against main a2562ec47d: 25 files conflict, against TUP1's branch 37; most are lists where both sides add lines.

- Made by more than one track, joined by hand (add/add): `packages/server/src/assistant/rules/personal.ts`, `packages/server/test/isolation-inputs/personal.ts`. Shared lists: the lines `Joins:` in autobuild/reports/TUP2S04.md and TUP2S04a.md.
- **`case person 27` turns red on purpose** when `personal_layouts` (TUP1) or `personal_pages` (TUP3) is there: their part needs its `export` member (packages/server/src/personal/parts.ts), with a case each.
- The canary's list (`canary-ways.ts`) turns red for every new procedure of main: each gets a way, or a line in `LEFT_OUT` whose reason is true.
- **Counts that both sides raised by the same number merge without a conflict and are wrong.** It happened with `restore` in `packages/db/test/tenant-tables.test.ts` (68 and 68 had to become 70). Compare the numbers of both sides in every list test.
- `packages/server-admin/src/lifecycle/export.ts`: both cuts of `change_log` stay; whether `EXPORT_RULE` stays 1 is looked at again (S09's brief).
- Language files: then `pnpm i18n:test-language`. Frozen files: take both sides, then `pnpm contract:record`.
- First load: 1.3 kB were left of 350 for all screen tracks (order 1345). S08 adds a hook to the runtime: measure `pnpm bundle:report`; what a page needs is loaded with the page.

## Traps

- Plan and briefs are changed only between two steps: `ab.mjs pause` before the review's gate, gate, edit, `replan`, push, `resume`. An edit while a step is open is undone and costs a try.
- Merge main only between two steps. The range printed for the next review then holds main's changes too: give the reviewer the merge commit as the start.
- A push while a pull request of the branch is open cancels its run. Do not close and reopen one to start a run.
- Order 1256 stands in the briefs S06 to S10: a refused command is not done another way.
- autobuild/failed/TUP2S04.patch is a leftover of a rescue; it is not archived.
- KUP4, KUP8, KUP13 and QUIET have readings of older sources.

## Numbers taken

Tenant migrations 4720 and 4721 (used), 4722 to 4729 (for a repair in S09). `EXPORT_RULE` 1. No platform migration, no new variable, no start-up check. The feature keys `personal.*` start off.

## Open, for S09 and for others

- S09's brief, work item 4: the three low points of S06's review about `personalData.export` (no reason is logged, the look for an open restore is not under the lock, no `no-store`).
- Not looked at by the canary (S07's review): the inbox's own AI reply to a customer, and routes that are no procedures (payment page, chat widget, directory sync). S09 decides whether they need a way.
- Way 12 of the canary waits at most 10 s for the change feed: another test that holds a writing transaction longer would make it red.
- **T12I:** until it registers its hook, a restore brings back own values that were erased after the restore point. The functions for it exist (`forgetPersonalIn`, `erasePersonalOnRecordIn`) and are tested.
- `personalData.export` has the right of `tenants.export` (`tenants.write`, the seeded role `owner` alone). If a support role ever gets that right, this procedure needs one of its own.
