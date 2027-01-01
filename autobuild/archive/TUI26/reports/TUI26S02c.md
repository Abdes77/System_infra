STATUS: DONE

Verify: whole run of the group owed
Deploy: migration 5990, edited in place, with 5991 and 5992 in the same release and before the servers. No online step, no variable.
events.ts: untouched

Attempt 2. The code, the tests and the documents are the first attempt's; I read the diff against the brief, found nothing to repair, changed none of it, and ran every check again. Only this report is new.

## Done when

1. **Every check of the step passes.** The checks of `autobuild/plan.json`, run on this tree on 30 December:
   - the two new test files exist.
   - `pnpm test packages/db/test/platform packages/db/test/contract`: 38 files, 2121 passed, exit 0.
   - `pnpm test packages/server/test/billing packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/tenants/subscription-end.test.ts`: 49 files, 2081 passed, exit 0.
   - `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`, exit 0. `--reviewed` waits for the review of this step; I did not write one.
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
   - the check of the whole run of TUI26S01b: exit 0.
   - not run: the check of this report's own lines, because writing it is my last action.
2. **`ended-cancelled.test.ts`**: every case the brief names is there and passes, in the first command above. The file also has cases for a save of another workspace's subscription, two deliveries at once, and holds that stand already.
3. **`ended-workspace.test.ts`: days, stage and `gone_at` as they were.** The assertions changed only in their lists of columns. Its model did change, for D13 and D15: see "Deviations".
4. **`ended-unpaid.test.ts`**: the five cases of the brief, by events through the whole app, pass in the second command above.
5. **`ended-cost.test.ts`**: passes with its limits unchanged (the file is not in the diff). See "Cost".

## The older test, checked

`packages/db/test/platform/ended-workspace.test.ts` changed beyond its lists of columns in three places of its model: it computes `cancelled`; a life whose subscription turns `unpaid` or `paused` beside one that ended, with no clock running, now expects the hold of 14 days; and an "end at once" comes without the two marks.

To see whether an older expectation became weaker, I ran the committed version of the file against the new SQL, in a temporary copy that is deleted again, with `cancelled` taken out of the answers of the helper `read`:

- **As committed: 41 of 43 passed.** One failure is the missing column in the case through `platformApi()`. The other is the generated lives, which stop at the first step that differs. There one life had its hold and open-until day later than the old model says (day 14, not 13.93), which is D15.
- **With one line more, the hold of D15: 42 of 43 passed**, all 2,400 lives to their last step. Only the missing column was left.

So no expected day, stage or `gone_at` of an existing case became weaker. The one change of days is D15's own, and it opens for longer, never shorter.

## Cost

The first attempt reported 1.23 as the highest ratio with a limit (1.5). I do not get that: the figures vary a lot from run to run. Five runs of `ended-cost.test.ts` whose figures I read, all green, had these highest limited ratios: 1.47, 1.38, 1.31, 1.49 and 1.45. The 1.49 is `billing_state` over all workspaces, which was 1.01, 1.04, 1.21 and 1.26 in the other four.

The diff does not touch `billing_state` or `platform.subscription_end`, so I take the 1.49 for noise of this machine and not for a cost of this step. I did not measure the commit before it. The margin is thin: this test can turn a run red without a fault in the code.

## Known limits

- A cancellation that was taken back at Stripe, whose event was lost, still counts as asked for: our row holds it at the end (`docs/DECISIONS.md`).
- After D15's 14 days, a workspace whose debt we still never heard of answers `cancelled` true, because `ended_at` has the day of the old subscription. That is D13 as worded. With TWS1's gate its website then goes offline although it only does not pay. No test asserts this one; I read it from the function.

## Local databases

The first attempt made `erp_test` anew. It also dropped and made anew `erp_multi_*` and `erp_moved_*`, local test databases without workspaces, because each test run migrates them. That is its account; I made nothing anew. My runs migrated `test`, `multi` and `moved` with "0 file(s) applied" and no complaint about a checksum. `erp_dev` and `erp_test_platform` I left alone, as told: by the first attempt's account they still have the old checksum of 5990, so `pnpm dev:stack` and `pnpm test:split` refuse until the track session makes them anew.

Deviations:
- The model in `ended-workspace.test.ts` changed as described above, where the brief speaks of lists of columns only. D15 changes what the generated lives do, so the old model could not stay.
- `tools/contract-frozen.json` has the new sum of `docs/contracts/tenancy.md`. The brief does not name the file; the frozen check needs it.
- Rule 14: nothing searched, all of it is specific to this platform.

Skipped: none

## Closing block

- Decisions: eight lines `- TUI26S02c: ...` and one `- CONTRACT 2026-12-30` line at the end of `docs/DECISIONS.md`.
- Fields and names for later steps: `workspace_end(...)` has `cancelled boolean` as its last column, `cancelled: boolean` in `WorkspaceEnd`, never null, no say in access; `platform.billing_end_checks.end_asked`, written only by `auth_subscription_save`; the hold of D15 is set there too; `ended-support.ts` of `packages/db/test/platform` has `asked` on a `Sub` and `cancelled` in an `Answer`.
- Changed older tests: `packages/db/test/platform/ended-workspace.test.ts` (lists of columns; its model learned D13 and D15); `packages/db/test/platform/ended-support.ts` (helper: the column and the note). No limit changed.
- Plan changes needed: none
- For the chain session: (1) `erp_dev` and `erp_test_platform` have to be made anew before `pnpm dev:stack` and `pnpm test:split`. (2) `ended-cost.test.ts` came to 1.49 of 1.5 once in five runs, in a function this step does not change; it may turn a whole run red. (3) For TWS1's gate: after D15's 14 days `cancelled` is true for a company whose debt we never heard of (see "Known limits"); D13 is worded so, decide whether that is meant. (4) The review names `docs/contracts/tenancy.md` by its full path; then `node tools/checks/frozen.mjs --reviewed` runs.
