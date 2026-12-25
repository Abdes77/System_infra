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
