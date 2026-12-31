# Review of TUI19S15a: payment alerts, close with a note

One problem found and corrected. **Full verify owed**: the catalog and a test changed. The coordinator runs it with `start TUI19S15a review` and adds the reviewer's own line; until then the check `report` is red ("billing-alert.test.tsx was changed after ... began").

Log read: no red case is an assertion.

The only red case of the build's run is `two-factor-tries.test.ts`, "the right password starts the count anew": "Test timed out in 5000ms". I read the log and the record; I did not run that file again.

## Found

1. **Medium (money), corrected.** For a payment alert whose reason this page does not know, the text said "Decide there whether to cancel the subscription ...", followed by the bare order "Cancel at once, not at the end of the period." Read in a hurry, that cancels a subscription that may have been bought properly, and a cancelled one cannot be brought back. It now says "If you cancel it, do so at once, not at the end of the period.", at `billing_unattached`, `billing_unprovisioned` and `billing_unmatched`, `next.other`. Changed: `packages/i18n/locales/en.json`, `ar-XB.json` (by `pnpm i18n:test-language`), and an assertion in `apps/admin/test/billing-alert.test.tsx`, red with the old words.

No protected file and no frozen contract file was changed.

## Run by me, on the corrected tree

| What | Result |
|---|---|
| the component command of the gate | 8 files, 252 passed |
| catalogue, change sets, waves, restore (admin), `signin-chunks`, `signin-callers` (client) | 8 files, 465 passed |
| `views apps/admin/src/routes/alerts` | "1 views get everything by props" |
| `--only typecheck`, `--only lint`, `--only check` | exit 0 each |
| the staff journey, alone | passed, 44.8 s of 52; "12 states scanned" |
| the same with `CARE_FULL=1` | passed; "2 states scanned" (`alerts-full`, `alerts-close-full`) |
| `pictures 3000 alerts alerts-close` | "4 pictures, 267.69 kB" |
| `lazy alerts` | first load 113 files, 614.99 kB gzip, as the build reported |

Afterwards `platform.alerts` of `erp_e2e` holds 0 rows and no server runs. The full verify was not run, as the gate note says.

## Tried to break: 28 changes, each red, each put back

- **Closing (13):** the check who is signed in before closing, acknowledging and the isolation check; `resolvable === true`; the final refusal; the old row without buttons; an answer that is no refusal; the reset of the last refusal; the new read of the list; the refusal at the field going with other text; `elsewhere` on the health tab; "you"; the empty field of each question.
- **The corrected sentence (1).**
- **Commit 025772ce6a (12):** `sameStaff()` taken out before each other request: catalogue (release, removal, undo), change sets (make, apply), waves (make; start, pause, resume, cancel; taking back), restore (switch, preview, start, cancel).
- **Commit f807df3d77 (2):** the pending view of the invitation and of the picker.

My first run of these was stopped at its time limit while a line was out of `views/care/restore/switch.tsx`. I put the line back and ran the rest again; `git diff` shows `apps/admin/src` and `apps/client/src` equal to the build's commit. All results in the table above came after that.

Not held by a test, as the build says itself: `closing.asking` in `useSameStaff(asking || closing.asking)`. I did not try it.

## The two commits without an independent review

- **025772ce6a:** right. I searched alerts, waves, change sets, restore and catalogue for every call that changes something: each has the check directly before it, and taking back asks before every part. Only the preview of a change set, which writes nothing, does not ask. Somebody who is still signed in is stopped only when `staff.me` cannot be read; nothing is sent then and it can be tried again. Taking back ends there, says what is left, and its words ("may be signed in") claim no more than is known.
- **f807df3d77:** right. The app host's `/` says that it loads, a workspace's `/` still draws nothing, and the invitation shows the page's own first line. The changed test waits for the button and fails without it.

## The form of this step

1. **Opened and sent without touching anything:** the button is disabled, nothing is sent (test run).
2. **What is sent:** `{ id, note }`, the id the question was opened for and the trimmed note; seen on the real client with `fetch` faked. No note stands in the next question, of the same or another alert: red when the emptying is taken out. Nothing is in localStorage or sessionStorage.
3. **A missing or empty member:** both are always sent; the server answers an empty note with `required`.

## Read and right

- **Every sentence about money** against `docs/RUNBOOK.md` ("Close by hand" and its query) and `docs/HUMAN_TODO.md` 1.TUI08-1 and 1.TUI08-3. Besides the point above they agree. Leaving the exception out of the question except at `other_reference` with a signup and at unknown reasons is what the runbook allows.
- **Callers:** `ConfirmCare` (eleven other files: without `hint` and `problem` it draws what it drew), `BillingAlert` (alerts page, health tab), `closedByStaff`.
- **The server:** `withClosedBy`, `noteIssues`, `alertsResolve`, `cleanReason`, `closedByPerson`. The page counts the note as the server does.
- **No connection:** changes have `networkMode: 'always'`, so a closing is never held back and sent later.
- **Await:** the new statements in `staff-care.spec.ts` are awaited; the step has no `fc.assert`.
- **Pictures:** I looked at `alerts-close` (desktop, phone) and `alerts-phone`; nothing is cut. They show no sentence that I changed, so they were not taken again.
- Nothing was copied from elsewhere.

## For the chain session

- For S16, no fault of this step: the runbook says in general to refund every paid invoice, but its query names one invoice for `billing_duplicate`. While that one is `not_cancelled_yet` it can be charged again. The page follows the query; the runbook should say which holds.

The full verify after this review was run by the coordinator on the merge of main c504fa1d67 (commit a0f1752ed7, fresh `erp_test`, 4610 s, 163,002 passed, 0 failed, log `.tmp/TUI19S15a-review-verify.log`):

Verify: exit 0

Note of the coordinator, 30 December 2026: the merge of main c504fa1d67 had taken the plan of this run away (the closing of TUI08), so the run was taken over anew on the restored plan; that clears a review report. This is the report of the one independent review of this step, unchanged but for the verify line, a line break after "Log read" and this note. After it only the merge and one test expectation of it changed (`apps/workspace/test/app-files.test.ts`, a0f1752ed7), both inside the full verify above; the reviewer of S15b reads them.

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `apps/workspace/test/app-files.test.ts`
- `autobuild/SPEC.md`
- `autobuild/archive/TUI08/PLAN_REVIEW.md`
- `autobuild/archive/TUI08/SPEC.md`
- `autobuild/archive/TUI08/plan.json`
- `autobuild/archive/TUI08/state.json`
- `e2e/plan-pages.ts`
