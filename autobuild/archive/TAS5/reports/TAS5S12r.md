STATUS: DONE

The send job is registered in every worker with the real cut (`cutForSender`), so a share by mail works from `screens.share` to the mailbox.
A copy holds what the sender may see and export at the moment of sending. No stand-in is left in `src`. No migration, no new dependency, no screen.

Verify: exit 0 in 2857 s

`Test Files 2639 passed | 34 skipped (2673)`, `Tests 114507 passed | 63 skipped (114570)`. This step adds no skipped test. Nothing under
`packages`, `docs` or `tools` changed after this run started (11:33:10 UTC, checked by file times).

This is attempt 2. Attempt 1 had edited `packages/server-admin/test/intake-profiles/procedures.test.ts`, which is protected. The gate restored
it and it is untouched now; the line about it in `docs/DECISIONS.md` is taken out. Everything below was run again in this attempt.

## Done when

- **`pnpm test packages/server/test/share/wired.test.ts`**: `Tests 24 passed (24)`, with `registerServerJobs()` and `testApp()`.
  - `describe('the copy from end to end')`: 13 (12 asked): admin; `limited`; all eight blocks, the calendar with an entry of today in the
    time zone of the share (Pacific/Kiritimati); a record deleted and one no longer readable, gone and counted ("2 parts"); a sender who
    exports the won deals only, with a deal no longer won that the cut keeps and the copy leaves out; the right to export taken away by the
    published role; a changed role; an attribute of the membership, unchanged and changed; a changed value; `records.csv` alone; no copy of the
    PDF in the file store, a table or the outbox; the row of the e-mail log; a stored value that is no screen.
  - `describe('the link from end to end')`: 6 (5 asked). `describe('TAS5 case 13')`: 5 (4 asked).
  - **`attributesHash` left out of `permissionsVersion`**, tried by hand and put back. Out of both places: exactly the attribute case fails
    (1 failed, 23 passed). Out of `screens.share` alone, or of the send job alone: 11 cases fail, the attribute case among them.
  - Every amount in these cases is in euros. A second currency and the period of a calendar are TAS5S27.
- **`share-worker.ts`** uses `cutForSender` and calls `defineScreensShareSend({ cut: cutForSender, leaseMs: config.leaseMs })` itself.
  `ERP_SLOW_TESTS=1 pnpm test packages/server/test/share/kill.slow.test.ts`: exit 0, 2 tests, 70 s,
  `TAS5 KAS15: shares=200 addresses=500 kills=5 twice=0 lost=0`.
- **`pnpm test packages/server/test/share packages/server/test/jobs packages/server/test/isolation/jobs.test.ts`**: exit 0,
  `Test Files 18 passed (18)`, `Tests 423 passed (423)`.
- **`pnpm kpi:k1 --gate`**: exit 0 in 213 s, `K1: 0 leaks (3985 cases, 0 failed; tenant tables covered 135 of 135; tenant procedures covered
  320 of 320; tenant jobs covered 71 of 71)`. The run wrote `autobuild/kpi.json`.
- **`git grep -n "cut:" packages/server/src`**: one place hands a cut over, `packages/server/src/jobs/index.ts:117`. The other hits are the type in
  `share/send.ts:68` and names of other files (`assistant/screens.ts`, `print/load.ts`, `jobs/workflows-cleanup.ts`, a comment in `ai/clip.ts`).
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: each exit 0.

Plan changes needed: none. Read for it: TAS5S21 to S24, S26, S27, S13r, S14r, S16r, S17r (there is no TAS5S15r). `wired.test.ts` grants
`assistant.screens` to its own workspace; when TAS5S22 puts it into `send-support.ts` that line is harmless.

Deviations:

- `packages/server/test/share/send-support.ts` is not under "Owns" and got what the new cases need: the role `placed` is held by a member now,
  `BRANCH` is exported, `moveToNewUnit` gives the unit's id, and `setDeal` and `removeDeal` are new. No case of today changed.
- K1: `sharedScreenCopyId` is seeded as the brief asks, and the entry's `prepare` writes the number of the owner's rights again just before the case
  runs. The case of another job publishes a configuration of A before it, and a copy asked for under an older one rightly ends `rights_changed`.
- `wired.test.ts` calls `testApp` with role and attribute caches of no lifetime, because its cases change roles between presses. With the shared
  caches a press up to 30 s after a change of rights writes the older number, and that copy then ends `rights_changed`: too strict, never too open.

The three `TAS5S12r` lines at the end of `docs/DECISIONS.md` hold these choices and how case 13 is proved.

For the chain session: `packages/server-admin/test/intake-profiles/procedures.test.ts` (track TIMPL1), case "a header of the list that looks like
data is counted and not shown", can fail by chance and turn a full verify red with nothing wrong. It asks that the whole answer does not
contain `123`, and the answer holds random ids and signatures; the note of attempt 1 names an offer id ending in `9123e4`. It passed in the verify above. No
code of this step can repair it: its owner should look for the parts of the telephone number with their blanks (`070 123`, `123 45`, `45 67`);
the change stands in commit 51f828ae0. If the gate's verify fails on this case alone, that is the cause.

Rows for TAS8: TAS8 is not here (no `packages/server/src/assistant/rules/`, no `tools/checks/assistant-actions.mjs`); TAS8 or the closing merge adds
the rows: `share` and `sharedRevoke` `always`, `sharedList` and `sharedGet` `read`.

Skipped: none. A mail by the real provider and the hosted renderer are the live checks TAS5S17r writes down.

UI deferred: nothing new. The share form, the list of own shares and the page `/shared/<id>` stand in the reports of TAS5S10r and TAS5S11r. What this step
adds for them: a copy asked for just before the sender's rights change is not sent, and the sender is told by a notification.

Rule 14: no search; everything here is specific to this product or small glue. No code copied.

Reuse: `trimScreen` (TAS10), `screenTypeIds`, `defineScreensShareSend`, `makeScreenCopy`; in the tests `send-support.ts`, `support.ts`, `seedWorkflowRows`,
`permissionsVersion`, `recipientAccess`, `redeemedSupportHandoff`, `setLimits`, the stand-in mailbox and renderer.
