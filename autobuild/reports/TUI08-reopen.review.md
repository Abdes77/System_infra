# Review: staff reopen a closed workspace (track TUI08, commit fdec59ca8)

Independent review of the newest commit in `/home/user/tui08-r16`. No commit made. Migration 5989 was not edited.
No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed by this review.

## Found and repaired

1. **Serious. `tenants.delete` could remove a workspace that was opened again and closed anew, or one being restored.**
   The checks (closed, confirmed, no restore) were read before the cancelling at Stripe, which takes seconds; the mark
   afterwards asked only for `status = 'closed'`. Now the mark is set in one transaction, under the lock of the tenant
   row, only for the closing the deletion began with, and only while no restore runs. `delete.ts`, four tests.
2. **Medium. The slower of two deletions answered "someone else just opened it again"**, because no row was marked.
   It answers `NOT_FOUND` now. Test.
3. **Small. `tenants.reopen` could leave "active but 404, never closed again"** in one case: the server's clock is
   behind the database's and the billing policy has 0 read-only days. The stored state came out `closed` and was kept.
   It is refused now (`until`, `not_future`). Test. No other way to that state was found.
4. **Medium. False texts about Stripe.** Deletion cancels every open subscription at once, before anything is removed,
   with no refund (`cancelSubscription`). The dialog, RUNBOOK "Delete one tenant" and one line of ARCHITECTURE said a
   person must cancel. Corrected. `delete.reopened` claimed cancelled subscriptions also where there were none.
5. **Small. After a refused or failed deletion the page kept its old state** (still "Open tenant again" when the
   deletion had begun) and the old error stood in the dialog when it was opened anew. Leaving the dialog reads the
   tenant again. Test.
6. **RUNBOOK, "Open a closed tenant again".** It told staff to look for a tried `tenants.delete`; a failed one leaves no
   audit row, so there is nothing to find. It names the export's `manifest.json` instead. Added: a restore does not make a
   half-deleted tenant open again; a restore of a closed tenant waits until it is resumed or cancelled by command; a
   workspace whose subscription ended opens in full without charge.
7. **C59-3** rewritten: plainer, one default, and it no longer says that the customer's page exists. The count of open
   questions is 40.

Four lines in `docs/DECISIONS.md` ("TUI08 (closed workspace, review)").

## The questions asked

- **Reopen against delete.** After the mark no order opens the workspace: tried with a deletion that failed and was
  repeated, one that marks while a reopening waits, a reopening that is under way while the deletion marks, a restore in
  between, two deletions, two reopenings. The mark blocks neither a deletion nor a restore. It stays after a restore,
  on purpose: files do not come back. A deletion that fails at its very first step (files unreachable) also sets it.
- **`billing_state` after reopening** (run): ended trial with a new end `trialing`; fixed shut date up to the new end
  cleared, a later one kept, that of a debt kept; closed by staff with a running subscription `active`; with an ended one
  `active` too (free use, as before the closing); overdue 20 days `restricted`. The sweep leaves the reopened trial
  alone and closes it when the new end and its read-only days are over.
- **Caches** (read): host 2 s, tenant state 30 s per server; the job workers read the state afresh.
- **`tenants.mine`.** Members only; invited, removed and unknown people get the same empty answer. A directory user who was
  deactivated has no membership (read). A support session belongs to one workspace and is refused on the app address
  (read, `session.ts`). Old clients read only `tenants`; `learnHostKind` and the signup page read only the status code.
  The field is optional. A member of a workspace being deleted sees it as `closed` until his membership goes with it.
  With 20,000 closed tenants the function took 2 to 11 ms.

## Faults planted

36 removals: 21 in the server, 8 in the SQL function (in the test database only), 7 in the staff page. Two stayed green
at first and got a case: the fixed shut date of a debt, and the waiting staff events (`role: 'admin'`). Run again, both
are red, like the other 34. Every removal was undone.

## For the release section of the RUNBOOK (not written there)

1. "Apply the platform migrations 5980 to 5989". Without 5989 the new code answers 500 to `tenants.mine` (the list of
   workspaces), to every `tenants.handoff` (so nobody gets from the shared address into a workspace) and to the staff
   page of a tenant. 5989 only adds a column and a function; the old code runs beside it unchanged.
2. From the deploy until the last old server is stopped, **delete no tenant and open none again**. An old server deletes
   without the mark, so a new one could open what is half removed. Stop them first (step 4), then both are safe.
3. Going back to the old code: the column stays and harms nothing, but point 2 holds again.
4. A tenant whose deletion failed before the release is not marked: check it by its export first.

## Open, not changed

- The overview says "Locked: payment is overdue" for every closed workspace, also for a trial that ended. Older than
  this change, but it now stands above "Open tenant again". One new text would do.
- When Stripe refuses to cancel, or a restore runs, the delete dialog says only "The tenant was not deleted".
- The buttons of the dialogs are under 44 px high on a wide screen, and those of the delete dialog on a phone too.
- The customer's page (TUI01) has to show `closed`; until then a member sees nothing new.

## RUN and READ

RUN, on a database of its own (`erp_rev_re`, one worker, dropped): the whole of `packages/server-admin/test` (1515 passed,
8 skipped); server isolation, auth, billing stage, sweep and `tenants` procedures, db platform and client role, both API
contracts (4430 passed); after the last edits `reopen` and `export-delete` again. Staff app tenant tests and i18n (220
passed). Typecheck of all packages, biome, `pnpm check`. The page in Chromium with a stand-in API at 1440 and 390 px, English
and ar-XB: no serious axe finding, no overflow; the "deletion has begun" and delete views were seen in English only.
NOT RUN: `pnpm verify`, the browser suites (`erp_e2e` was in use; the changed e2e specs were only read), an old server
beside the new one (reasoned from the code and from the removal "mark: not set").

# Second review, 25 December 2026: opening again, fitted to main's deletion in phases (commit d902aea8fc)

**SHIP**, with the repairs below (uncommitted, in the working tree). The part above judged the old deletion and its mark
`removal_started_at`; that mark is gone. No frozen contract file was changed. Nothing in `lifecycle/` or `tenant-lock.ts` was changed.

## Found and repaired

1. **Critical, rare. A workspace could be opened (answer 200) and deleted whole at the same moment.** `tenants.delete` makes its
   operation without a lock on the tenant. One made after `tenants.reopen` had ended the open deletion and before its commit
   still read the tenant as closed, passed every look and removed files, rows and the tenant. ARCHITECTURE named the gap as
   harmless. The window is some milliseconds, longer when the server stalls. Now the opening locks `tenant_operations` against
   new rows until it commits (`procedures/reopen.ts`). The new test was red without the lock: `deleted: true` beside the opening.
2. **Medium. Staff were not told that the subscription may be gone.** A deletion cancels at Stripe in `check`, long before it
   removes anything. An opened workspace whose subscription it cancelled opens in full, and the tab Billing says "Paid".
   The dialog and the RUNBOOK say it now, also for a deletion that failed earlier. The word "Paid" itself is older; see below.
   Text only: no test of its own.
3. **Small. RUNBOOK: `lifecycle.operations` does not say whether the notice went out** (`notice_sent_at` is not in the answer).
   It now says how to tell: `reason` `automatic`, unless `progress.notice` is `no_billing_user`.

## Judged and right

- Files begin to go only after `filesRemoved` is saved by a fenced checkpoint; a `running` deletion in `objects` counts as begun before
  that. In both orders the row lock of the operation decides. Failed half-way, retried, two deletions, certificate alone: refused.
- Queued, `check`, `retain`, automatic and staff's: ended in the same transaction, no hold on a later closing.
- `closed_tenants_of`: definer, fixed path with `pg_temp` last, granted to the two API roles only, the asked user's workspaces only.
- Feature `admin.core`, permission `tenants.write`; the audit row holds reason, closing, end and the ended deletion.
- `sameSession` guards: right in the normal case, the caches are filled as before.
- Day counts (30 read-only, closed, notice from day 23, deleted from day 30 and 7 days after the notice) match the code. No text
  for the customer names a day of deletion, apart from the lifecycle's own notice.

## Open, not changed

- "Paid" on the tab Billing for a workspace whose subscription has ended is false; it needs the state of the subscription in `overrides.get`.
- The cancelling at Stripe can still go on for some seconds after an opening: only `lifecycle/delete.ts` could stop between two
  subscriptions. The cleaner end of point 1 is there too: `createOperation` for a deletion under the lock of the tenant.
- A notice that is being sent at the moment of the opening still goes out.
- `apps/admin/test/staff-change.test.tsx` has one red test on this commit ("puts the answer to a save of the first into no cache of the
  second"). It is not of this change: `claude/final-build-tui08` already corrects the test (cd65a9a298); it merges without conflict.

## RUN and READ

RUN on `erp_rev_ro` (one worker, dropped): `test/tenants` and `test/lifecycle` of server-admin with the slow files (216 passed, 2 failed);
`reopen` and `trials/lock-order` (40 passed); client functions, platform API, client role, closed workspace (804 passed). The 2 failures are
`lifecycle/stack.slow.test.ts` "drops the old month": the audit month of November 2025 is answered `too_recent`. It touches nothing of this
change; the cause was not looked into, and it was not run without the change.
Planted faults: 12 in `reopen.ts` and 4 in the SQL function, each red. 70 rounds of opening, deleting, extending, grace, retention,
the billing sweep, the hourly part and the tick at once on one tenant: 27 opened, all whole; no deadlock, no 500 (a throwaway test, removed).
Staff pages touched and i18n: 294 passed, 3 failed under load, all in `staff-change`; run alone only the one above stays red.
Typecheck of server-admin, biome on the changed files, `pnpm check` exit 0.
NOT RUN: `pnpm verify`, browser suites, the merge with the newest branch commit; the longer dialog text was not seen in a browser.
