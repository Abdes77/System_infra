# S3 of chain-f-lifecycle-1: the texts for the documents

31 places in 10 files, all under /home/user/System_infra/docs/. Nothing in the repository was changed.
Every OLD text below was found exactly once in its file (working tree of 25 December 2026). Order inside a file is top to bottom.
"Append" means that there is no old text. The outer fences (four tildes) are not part of the text.

**[CHECK S2]** marks what depends on how S2 is finally built (written from its brief). It stands inside the new texts: compare,
correct, and take every mark out before the commit: `grep -rn "CHECK S2" docs` must find nothing.


## docs/RUNBOOK.md

### 1. "Delete one tenant", when to delete

OLD

~~~~
When to delete: a customer who closed their account is deleted by itself 30 days after closing
(`docs/REQUIREMENTS.md` section 9, B4), after a notice by email; see "Automatic deletion of closed
tenants, and how to hold it" below. Delete by hand only when it has to be sooner.
~~~~

NEW

~~~~
When to delete: 30 days after the customer closed the account (`docs/REQUIREMENTS.md` section 9,
B4). Staff do this by hand. A closed tenant is deleted by itself only when staff have switched that on
for this one tenant; see "Automatic deletion of closed tenants, and how to hold it" below. Before you
delete, by hand or not, ask the customer about invoices and other documents the law makes them keep:
they are deleted with the tenant.
~~~~

### 2. the release list, point 8 (near line 231)

OLD

~~~~
8. (track T11F) **A condition of the next hosted release:** `OPS_S3_BUCKET` exists before this
   release, else staff exports stop with `no_store` (today they work) and automatic deletions wait.
   The bucket and its variables: [docs/HUMAN_TODO.md, item 2.T11F-1](HUMAN_TODO.md).
~~~~

NEW

~~~~
8. (track T11F) **A condition of the next hosted release:** `OPS_S3_BUCKET` exists before this
   release, else staff exports stop with `no_store` (today they work), and so does every deletion.
   The bucket and its variables: [docs/HUMAN_TODO.md, item 2.T11F-1](HUMAN_TODO.md).
   The bucket alone deletes nobody: automatic deletion is off for every tenant after the release,
   until staff switch it on for one ("Automatic deletion of closed tenants, and how to hold it").
   For that, `pnpm seed:platform` must have run after the release (`docs/HUMAN_TODO.md`, item 6.2).
~~~~

### 3. "Delete a tenant (track T11F)", phase 3

OLD

~~~~
3. `objects`: the tenant's uploaded files and its export files are removed.
~~~~

NEW

~~~~
3. `objects`: first the last look, whether the tenant may still be deleted (below); then the tenant's uploaded files and its export files are removed.
~~~~

### 4. "A tenant reopened while it is being deleted"

Note: Replaces the paragraph that says "no lock is held between that look and the first removal". When TUI08 is in main, its reopening refuses by itself: replace "There is no button ..." then.

OLD

~~~~
**A tenant reopened while it is being deleted.** Each slice of `retain` and the start of `objects` read the tenant again: when it is no longer closed, the deletion ends `cancelled` with `not_closed` and every row is still there. What the tenant has lost by then: its Stripe subscriptions, cancelled in `check` (it needs a new one), and, only when a slice stopped in the middle of `objects`, some or all of its uploaded files and its export files (the rows that name the files stay). From `purge` on the deletion goes to its end. After reopening a tenant, read `lifecycle.operations { tenantId }`: only a deletion that ended `cancelled` `not_closed` has stopped; one whose `progress.phase` reaches `purge` had passed its last look (no lock is held between that look and the first removal) and deletes the tenant although it is open again.
~~~~

NEW

~~~~
**The line after which nothing stops a deletion.** A deletion looks at the tenant when it starts, again while it writes the audit log to files, and a last time right before it removes the first file. During the last look nobody else can change the tenant. If the tenant is open again, or was closed anew since the deletion was asked for, the deletion ends `cancelled` with `not_closed`, and every row and file is still there. If the last look finds nothing against it, the deletion has crossed the line: it goes on to its end, whatever anyone changes afterwards. Reopening, switching the feature off or giving more time no longer helps, and there is no undo. [CHECK S2]

**Before you reopen a tenant,** read `lifecycle.operations { tenantId, kind: "delete" }`. There is no button for reopening yet; it is done by hand in the database, and the database does not refuse it, so this look is yours to take.

- No deletion, or only `cancelled` ones: reopen it.
- `queued`: stop it first with `lifecycle.cancel { operationId, reason }`, then reopen.
- `running`, `progress.phase` `check` or `retain`: reopen at once, then read the operation again. `cancelled` with `not_closed` means that it stopped in time.
- `running` or `failed`, with `progress.phase` `objects`, `purge` or `platform`: do not reopen. The data is gone or going. [CHECK S2: can staff see in `progress` that the line was crossed? If so, name that field here instead of the phase.]
- `failed` in `check` or `retain`: nothing was removed; reopen it.

What a tenant has lost although its deletion stopped in time: its Stripe subscriptions, if the deletion had come past `check`. It needs a new one.
~~~~

### 5. "A failed deletion", its last sentence

Note: The `errorCode` list in the same paragraph stays as it is.

OLD

~~~~
An automatic deletion that failed is made again after 24 hours.
~~~~

NEW

~~~~
An automatic deletion that failed is made again after 24 hours, as a new one with a new email and 7 full days, as long as the feature is still on for the tenant.

**A deletion that failed half-way** (`failed` with `progress.phase` `objects`, `purge` or `platform`). The tenant can no longer be reopened, not even after a restore of the tenant: part of its data is gone, and the record that a removal began stays. Finish it: fix the cause, then run `tenants.delete` again. The new deletion asks everything anew (is the tenant closed, is a restore run open) before it goes on. [CHECK S2]
~~~~

### 6. "Automatic deletion of closed tenants", the first paragraph

Note: The heading and the blank line below it stay.

OLD

~~~~
A closed tenant is deleted by itself 30 days after it was closed (`tenants.close` sets the date). The hourly part makes the deletion 7 days before and emails the person responsible for payment; the deletion is never earlier than 7 days after that email. A closed tenant without a billing user or a usable address gets no email and is still deleted (`progress.notice: no_billing_user`). Only status `closed` leads to deletion; non-payment never deletes data. Without the storage for retained files (`OPS_S3_BUCKET`) no automatic deletion is made and no email goes out; once it exists the next hour makes the deletions that are due, each with its email and a day at least 7 days later. After the release of this track, tenants that were closed long ago get their notice first and are deleted 7 days later or later.
~~~~

NEW

~~~~
**It is off for every tenant.** A closed tenant is deleted by itself only when staff have switched on the feature `lifecycle.auto_delete` for it. Every other closed tenant stays until staff delete it ("Delete one tenant"). So look through the closed tenants regularly (`tenants.list` with `status: "closed"`) and delete those whose 30 days are over.

**What happens once it is on.** The tenant's day is 30 days after it was closed (`tenants.close` sets the date), or later when staff gave more time. Seven days before, an hourly job makes the deletion and emails the person responsible for payment, naming the day. The deletion never comes sooner than 7 days after that email, so a tenant that was closed long ago gets its email first and is deleted 7 days later or later. Only status `closed` counts: a tenant that has not paid is never deleted by itself, however long it is shut. Without the storage for retained files (`OPS_S3_BUCKET`) no deletion is made and no email goes out.

**One tenant at a time, never a plan.** The invoices a customer wrote in the app, and their PDFs, are deleted with the tenant. The law makes the customer keep them, and `docs/REQUIREMENTS.md` section 9 asks for at least 7 years. The app cannot recognise them yet: an invoice is a record of a type the customer made. So a person looks first, for each tenant. The page of a plan in the staff application also shows a switch for this feature: leave it off. Later the job itself will leave alone every tenant that holds a posted financial document (chain C's rule, order 591). That is connected after track T15D; until then this rule is kept by people only.

**Switch it on for one tenant.**

1. Once after the release that brings the feature: `pnpm seed:platform` has run (`docs/HUMAN_TODO.md`, item 6.2). Before that the feature is missing from Overrides and setting it is refused with `unknown_feature`. The bucket of item 2.T11F-1 exists.
2. The tenant is closed. Do not switch it on before: whatever the customer writes after your check would be missed.
3. Ask the customer in writing whether they wrote invoices, credit notes, receipts or other documents here that they must keep, and keep the answer. Export the tenant ("Export one tenant") and look for such records and files yourself. If there are any, or you are not sure, stop here: leave the feature off.
4. In the staff application open the tenant, then Overrides, set `lifecycle.auto_delete` to on and save. The change is in the audit log.
5. Check it: `lifecycle.retention { tenantId }`. `deleteAt` is the day by the closing date. `pending` is the waiting deletion, with `reason` `automatic`; its `notBefore` is the day that holds. It appears within the hour when the day is at most 7 days away or already past, else 7 days before the day. The alert `deletion_due` names it too. If `pending` stays empty, read on: "Nobody can be told", "The clock", an earlier `lifecycle.cancel`, or a missing bucket.
6. Check the email in the mail provider's log (idempotency key `lifecycle-notice:<operation id>`). The app only knows that the mail was handed over. If it came back, stop the deletion (below) and reach the customer another way.

**Switched off, and on again.** Off: nothing new is made or mailed, and a waiting deletion stays `queued`, removes nothing and is marked `progress.paused` within the hour. On again: the hourly job ends the marked deletion (`cancelled`, `switched_off`) and makes a new one, with a new email and 7 full days. If you switch off and on again before the hourly job has looked, there is no mark, and the old email and its day still hold. A deletion that is already running stops too, as long as it has not crossed the line ("Delete a tenant"). A deletion that staff asked for does not look at the switch at all. [CHECK S2: how a running one ends]

**Nobody can be told, nothing is deleted.** A tenant without a person responsible for payment, or whose person has no usable email address, is not deleted by itself. Nothing happens until its day has passed; then the alert `deletion_untold` (a warning, so it is mailed to staff) names the tenant and the day. Then either reach the customer another way and delete the tenant by hand ("Delete one tenant"), or have a person with a working address entered: the email then goes out within the hour and the deletion follows at least 7 days later. No screen and no staff command enters that person yet; Claude Code does it in the database (`platform.tenant_billing.billing_user_id`).

**The clock.** All days are judged on the clock of the database. When the clock of the server that runs the hourly job is more than 5 minutes away from it, that job makes no deletion, sends no email and dates nothing, and writes `autoDeletions skipped, this clock and the database are apart` to the log. Set the server's clock right; the next hour goes on by itself. A wrong clock can delay a deletion, never bring it forward. [CHECK S2: the looks of the deletion itself]

**A restore run left open.** While a restore of the tenant is open ("Restore one tenant to a past moment") nothing is deleted: the deletion ends `failed` with `restore_open`, and the alert `lifecycle_failed` names it. Find the run with `tenantRestore.list` and end it with `tenantRestore.cancel { runId }`, or let it finish. Do not leave it open: 24 hours after each such failure a new deletion is made, and the customer gets one more email with a new day. A finished restore does not move the day; if the customer needs time to look at the result, give more time (below).
~~~~

### 7. the bullet "See it"

OLD

~~~~
- See it: `lifecycle.retention { tenantId }` answers `deleteAt` and the waiting operation; the alert `deletion_due` names each deletion within 7 days.
~~~~

NEW

~~~~
- See it: `lifecycle.retention { tenantId }` answers `deleteAt` and the waiting operation; the alert `deletion_due` names each deletion within 7 days, but not one that is paused.
~~~~

### 8. the bullet "Give more time" (extend)

OLD

~~~~
- Give more time: `lifecycle.setRetention { tenantId, closedKeepDays, reason }` (at least 30 days; also `auditKeepYears`, at least 7). A deletion more than 7 days away again is cancelled and made anew later, with a new email.
~~~~

NEW

~~~~
- Give more time: `lifecycle.setRetention { tenantId, closedKeepDays, reason }` (at least 30 days; also `auditKeepYears`, at least 7). A deletion more than 7 days away again is cancelled (`extended`) and made anew later, with a new email. This works until the deletion has crossed the line, also while it is `running` in `check` or `retain`. [CHECK S2]
~~~~

### 9. the bullet "Stop it"

OLD

~~~~
- Stop it: `lifecycle.cancel { operationId, reason }` while it is `queued`. The hold lasts until the tenant is closed again. A deletion that is `running` cannot be cancelled.
~~~~

NEW

~~~~
- Stop it: `lifecycle.cancel { operationId, reason }` while it is `queued`, also when it is paused. The hold lasts until the tenant is closed again, also when the feature is switched off and on. A deletion that is `running` cannot be cancelled; switch the feature off, which stops an automatic one that has not crossed the line.
- Delete at once: `tenants.delete` takes the waiting deletion over, paused or not. From then on it is a deletion by staff: no switch, no day and no email count any more.

**Why an automatic deletion ended without deleting** (`errorCode` in `lifecycle.operations`):

| Code | What it means | What staff do |
| --- | --- | --- |
| `not_closed` | the tenant was reopened, or closed anew | nothing; after a new closing the 30 days start again |
| `extended` | staff gave more time | nothing; a new one is made 7 days before the new day |
| `switched_off` | the feature was switched off | nothing; switched on again, a new one is made with a new email |
| `not_due` | the last look found the day, or the 7 days since the email, not reached | nothing; a new one is made. If it comes back, compare the clocks |
| `staff`, or another text | staff cancelled it | the hold lasts until the tenant is closed again |
| `restore_open`, `no_store`, `stripe_cancel_failed` (state `failed`) | see "A failed deletion" above | end the cause; a new one is made after 24 hours |

[CHECK S2: the codes; add `posted_documents` only when the question about posted documents is connected after T15D.]
~~~~


## docs/ARCHITECTURE.md

### 10. section 10, the list of feature keys

OLD

~~~~
`calendar.view` (block `calendar`, off unless granted).
~~~~

NEW

~~~~
`calendar.view` (block `calendar`, off unless granted).
`lifecycle.auto_delete` (chain-f-lifecycle-1; off, in no plan): whether a closed tenant is deleted by
itself (section 13, "Data lifecycle"). It is a switch of the platform, listed in `STAFF_ONLY_FEATURES`
of the same file: `me.get` and `billing.plans` leave such keys out of what they answer
(`customerFeatures`).
~~~~

### 11. "The tick" (3735)

OLD

~~~~
one slice of the due operation whose last checkpoint is oldest;
~~~~

NEW

~~~~
one slice of the due operation whose last checkpoint is oldest (a waiting automatic deletion that is paused, or whose tenant's key is off, is never due);
~~~~

### 12. "Automatic deletion" (3747)

OLD

~~~~
**Automatic deletion.** Only a tenant in status `closed` is deleted by itself (non-payment never is): `closed_keep_days` (30) after `closed_at`. The hourly `autoDeletions` makes a `queued` operation 7 days before (never due sooner than 7 days after its notice) and mails the notice to the billing user once; without a billing user or a usable address the operation notes `no_billing_user` and goes on without a mail. A staff cancel holds until the tenant is closed again; `lifecycle.setRetention` lengthens the time. Without an ops store (production without `OPS_S3_BUCKET`) the part makes no operation and sends no notice and reports `skipped: 'no_store'`: the deletion could not keep the audit rows and would end `no_store`.
~~~~

NEW

~~~~
**Automatic deletion.** It is off for every tenant until staff give the tenant the key `lifecycle.auto_delete` by an override. Only a tenant in status `closed` is deleted by itself (non-payment never is): `closed_keep_days` (30) after `closed_at`. The hourly `autoDeletions` makes a `queued` operation 7 days before (never due sooner than 7 days after its notice) and mails the notice to the billing user once. A staff cancel holds until the tenant is closed again; `lifecycle.setRetention` lengthens the time.

- **Nobody told, nothing deleted.** For a tenant without a billing user with a usable address no operation is made. The part looks again each hour, and `deletion_untold` tells staff once the day has passed.
- **Key off.** A waiting automatic operation gets the mark `progress.paused` and stays `queued`. *Paused* has one definition, `pausedDeletionSql` of `@erp/db` (`queued`, no `requested_by`, reason `automatic`, the mark present), used by the tick, the hourly part, the alerts, the archive drop and the restore guard; a paused operation holds up none of them. Once the key is on again the hourly part ends it `switched_off` and makes a new one, with a new notice, in one transaction.
- **The clock.** When the tick's time and the platform database's are more than 5 minutes apart, the part only withdraws (cancels for a tenant no longer closed, marks for a key that is off) and reports `skipped: 'clock'`.
- **No ops store** (production without `OPS_S3_BUCKET`): the part makes no operation and sends no notice and reports `skipped: 'no_store'`: the deletion could not keep the audit rows and would end `no_store`.
- **Cancel codes that are no hold:** `not_closed`, `extended`, `switched_off`, `not_due`. Any other holds until the tenant is closed again.
- **Financial documents.** Nothing here knows a customer's invoice: it is a record of a type the customer made. Until a question about posted documents is connected (its place is in `objects`, before the last look; built after T15D), the key goes to single tenants staff have checked, never to a plan (`docs/RUNBOOK.md`, "Automatic deletion of closed tenants, and how to hold it"). [CHECK S2: the place]
~~~~

### 13. the alerts (3757)

OLD

~~~~
and `deletion_due` (info, an automatic deletion within 7 days).
~~~~

NEW

~~~~
`deletion_due` (info, an automatic deletion within 7 days; not a paused one) and `deletion_untold` (warning, the key is on and the day has passed, but nobody could be told, so the tenant is not deleted).
~~~~

### 14. "Deleting a tenant as an operation" (10991), `objects`

OLD

~~~~
`retain` in each slice and `objects` before it removes anything read the tenant again and end `cancelled` `not_closed` when it was reopened)
~~~~

NEW

~~~~
`retain` in each slice and `objects` before it removes anything ask again whether the tenant may be deleted, see "The line" below)
~~~~

### 15. the same paragraph, its last sentence (restore guard)

OLD

~~~~
refuses a restore of a tenant with a queued or running deletion or export.
~~~~

NEW

~~~~
refuses a restore of a tenant with a queued or running deletion or export, but not for a paused automatic deletion.

**The line (chain-f-lifecycle-1).** `mayDelete` is the one question whether a deletion may go on. For every deletion: the tenant is `closed`, by the same closing as the operation's own (kept in its cursor), and no restore run is open. For an automatic one also: the key is on, the operation is not paused, the day is reached and the notice was sent at least 7 days ago, all on the database's clock. It is asked in `check` before Stripe, at the start of each slice of `retain`, and a last time by `beginRemoval`, right before the first removal: one transaction that locks the tenant's row, asks, and writes the mark `cursor.removalStartedAt` with the operation's lease checked, so a holder that lost its lease stops. A change of the tenant comes either before that lock, and is seen, or after the mark. After the mark the operation asks nothing more and runs to its end. Only its own mark (or a phase past `objects`, or a file count saved by an earlier release) spares an operation the question; every later operation asks it in full. `removalBegun(tenantId, conn)` says whether any deletion of the tenant that was not cancelled has crossed the line; a reopening must ask it under the same lock. It stays true after a deletion that failed half-way, also after a restore, so such a tenant cannot be reopened. [CHECK S2: all names and the places of the looks]
~~~~


## docs/design/part-11.md

### 16. section 1, S5

OLD

~~~~
A closed account is deleted by
itself 30 days after closing (staff can extend), with an email to the person responsible for
payment 7 days before.
~~~~

NEW

~~~~
A closed account is deleted by
itself 30 days after closing (staff can extend), with an email to the person responsible for
payment 7 days before; since chain-f-lifecycle-1 only where staff have switched it on (2.12).
~~~~

### 17. 2.12

OLD

~~~~
(`tenant_billing.billing_user_id`) once. Staff extend with `lifecycle.setRetention` (the waiting
operation's `not_before` moves) or cancel the operation. A tenant that is no longer `closed`
when the operation starts ends it as `cancelled`. Only status `closed` starts this: non-payment
never deletes data (`docs/REQUIREMENTS.md` section 9), and T06B's `restricted` and `shut` states
are not `closed`.
~~~~

NEW

~~~~
(`tenant_billing.billing_user_id`) once. Staff extend with `lifecycle.setRetention` (the waiting
operation's `not_before` moves) or cancel the operation. A tenant that is no longer `closed`
when the operation starts ends it as `cancelled`. Only status `closed` starts this: non-payment
never deletes data (`docs/REQUIREMENTS.md` section 9), and T06B's `restricted` and `shut` states
are not `closed`.

Changed by chain-f-lifecycle-1 (`docs/DECISIONS.md`):

- **A switch.** Nothing of this runs for a tenant without the key `lifecycle.auto_delete`, off
  everywhere at first. Staff give it to single tenants they have checked for documents the law makes
  the customer keep, not to a plan: a customer's invoice is a record of its own type, which 2.11
  cannot name, and it goes with the tenant.
- **Off** pauses a waiting deletion; **on again** replaces it by a new one with a new notice and 7
  full days.
- **Nobody told, nothing deleted.** Without a person responsible for payment who has a usable address
  no automatic deletion is made; staff get an alert once the day has passed.
- **The clock.** Days are judged on the database's clock. A server clock more than 5 minutes away makes,
  mails and dates nothing.
- **The line.** Right before the first removal the deletion locks the tenant's row, asks everything
  once more and writes a mark in the same transaction. A reopening, a longer retention or the switch
  counts before that mark and not after it. [CHECK S2]
~~~~

### 18. 2.21, the list of alert rules

OLD

~~~~
`lifecycle_failed`, `archive_refused`, `partitions_short`, `default_rows`, `deletion_due`).
~~~~

NEW

~~~~
`lifecycle_failed`, `archive_refused`, `partitions_short`, `default_rows`, `deletion_due`;
chain-f-lifecycle-1: `deletion_untold`).
~~~~

### 19. 4.6, "Deletion phases"

Note: [CHECK S2]

OLD

~~~~
`not_closed`) → `retain` (2.11) → `objects` (`objectStore()?.removeTenant`, the tenant's
`exports/` keys)
~~~~

NEW

~~~~
`not_closed`) → `retain` (2.11) → `objects` (first the last look and its mark, 2.12, "The line"; then
`objectStore()?.removeTenant`, the tenant's `exports/` keys)
~~~~

### 20. section 7, what people notice

OLD

~~~~
its data is deleted, and the workspace is deleted 30 days after closing unless staff extended
  it.
~~~~

NEW

~~~~
its data is deleted, and the workspace is deleted 30 days after closing unless staff extended
  it. Since chain-f-lifecycle-1 both happen only for a workspace staff switched it on for (2.12).
~~~~


## docs/THREAT_MODEL.md

### 21. at the end of the file, after one blank line

Note: Check the names of the tests against the final files.

APPEND

~~~~
## Automatic deletion of closed accounts (chain-f-lifecycle-1)

What can go wrong is not that somebody reads data, but that an account is deleted that should have been
kept. Nothing brings it back except a backup.

| Boundary | Threat | Control | Proof |
| --- | --- | --- | --- |
| The switch | closed accounts are deleted because a release or a variable came, not because a person decided it | the key `lifecycle.auto_delete` is off everywhere; staff give it to one tenant with an audited override; the hourly job asks it inside its queries, and a waiting deletion whose key is off is never started | `packages/server-admin/test/lifecycle/auto-switch.test.ts` |
| Reopening against the first removal | staff reopen an account in the moment its deletion begins, and an open account is deleted | the last look, under a lock on the tenant's row, and the mark that removal began are one transaction: a reopening comes before it and stops the deletion, or after it and finds the mark | `packages/server-admin/test/lifecycle/line.test.ts` [CHECK S2] |
| Two runners of one deletion | a runner that lost its turn removes files beside, or after, the one that took over | the mark is written only by the holder of the lease, in the transaction of the last look; else that transaction is undone and the runner stops | `packages/server-admin/test/lifecycle/line.test.ts`, `packages/server-admin/test/lifecycle/tick.test.ts` [CHECK S2] |
| The clock of one server | a server with a wrong clock mails a wrong day to every closed account, or deletes early | the days are judged on the database's clock; more than 5 minutes apart, the hourly job makes, mails and dates nothing | `packages/server-admin/test/lifecycle/auto-switch.test.ts`, `line.test.ts` [CHECK S2] |
| Nobody was told | an account is deleted although no email could be sent | no notice, no automatic deletion; the alert `deletion_untold` tells staff once the day has passed | `packages/server-admin/test/lifecycle/auto-switch.test.ts`, `packages/server-admin/test/lifecycle/alert-rules.test.ts` |
| The key seen by customers | a customer reads that its account is marked for deletion | `me.get` and `billing.plans` leave the key out | `packages/server/test/device/open.test.ts`, `packages/server/test/billing/self-service.test.ts` |

What remains:

- **A customer's invoices are deleted with the account**, although they must be kept for at least 7 years. The app cannot
  recognise them. Only the check staff make before they give the key prevents it (`docs/RUNBOOK.md`,
  "Automatic deletion of closed tenants, and how to hold it"; `docs/OPEN_QUESTIONS.md`, C11F-1).
- The page of a plan in the staff app offers the key like any other. A staff member with `plans.write` who
  switches it on there switches it on for every closed account of that plan. Each still gets its email
  and 7 days, and staff the alert `deletion_due`.
- A sent notice is one the mail provider took. A mail that came back is not noticed.
- Reopening is done by hand in the database until a staff command for it exists. The database does not refuse
  it after the line; staff have to look first.
- With the key off everywhere, closed accounts stay longer than 30 days unless staff delete them.
~~~~


## docs/HUMAN_TODO.md

### 22. 2.T11F-1

OLD

~~~~
Without a bucket, deletions and exports fail `no_store` in production.
~~~~

NEW

~~~~
Without a bucket, deletions and exports fail `no_store` in production. With the bucket nothing is deleted by itself either: that is a switch of its own, off for every account (item 12.T11F-2).
~~~~

### 23. after 12.T11F-1: a new item 12.T11F-2

Note: 12.T11F-1 itself stays as it is: it is about exports only.

OLD

~~~~
   - Confirm: its `manifest.json` says `snapshot: branch`, and no branch named `erp-export-…` is left in the Neon console.
~~~~

NEW

~~~~
   - Confirm: its `manifest.json` says `snapshot: branch`, and no branch named `erp-export-…` is left in the Neon console.
12.T11F-2 (from chain-f-lifecycle-1; staff, whenever a customer closes their account) **Closed accounts: delete them by hand, or switch the automatic deletion on for that one account.** After the release nothing is deleted by itself. Once after that release Claude runs `pnpm seed:platform` (item 6.2), else the switch is not there. For each closed account staff then ask the customer whether they wrote invoices or other documents here that the law makes them keep, and look for them. None: set `lifecycle.auto_delete` to on for this account (staff app, the tenant, Overrides), or delete it by hand after 30 days. Some, or not sure: leave it off and keep the account. Steps: `docs/RUNBOOK.md`, "Automatic deletion of closed tenants, and how to hold it". **Never switch it on for a plan:** it would delete the invoices of every closed customer on it, and `docs/REQUIREMENTS.md` section 9 asks for at least 7 years (`docs/OPEN_QUESTIONS.md`, C11F-1).
   - Confirm: `lifecycle.retention` for that account shows the day and, from 7 days before it, the waiting deletion; no plan has the feature on its page in the staff app.
~~~~


## docs/OPEN_QUESTIONS.md

### 24. summary: the count

Note: Count again at the merge: TUI08 brings C59-3 and may change the same words.

OLD

~~~~
**Fifty owner questions are open**:
~~~~

NEW

~~~~
**Fifty-one owner questions are open**:
~~~~

### 25. summary: the list

OLD

~~~~
and C15T-1 (part 15, for the accountant), added 24 December 2026.
~~~~

NEW

~~~~
and C15T-1 (part 15, for the accountant), added 24 December 2026, and C11F-1 (closed accounts), added 25 December 2026.
~~~~

### 26. at the end of the file, after one blank line

APPEND

~~~~
### Part 11: invoices in a closed account (25 December 2026)

Nothing waits for it; the default is in force.

- **C11F-1. What happens to the invoices a customer wrote in the app when it closes its account?** Your two rules meet here: a closed account is deleted after 30 days, and financial documents are kept at least 7 years (`docs/REQUIREMENTS.md` section 9). Today an invoice is deleted with the account, because the app cannot tell it from any other record. Default: no account is deleted by itself; staff look at each closed account, and one that holds such documents, or may hold them, is kept. Once invoices are a part of the app of their own (part 15), an account with a posted one is left alone by the automatic deletion. **What that means:** such an account is then kept whole, customers' personal data included, for longer than the 30 days. The other way: only the financial documents are kept for the 7 years and the rest is deleted after 30 days, which has to be built. Please ask the lawyer who reads the privacy texts whether keeping the whole account is allowed, and whether it is enough to hand the documents to the customer.
~~~~


## docs/DECISIONS.md

### 27. at the end of the file, directly under the last line

Note: `docs/DECISIONS.md` grows at its end on every branch: at the merge of main keep both sides.

APPEND

~~~~
- chain-f-lifecycle-1: the automatic deletion of closed accounts gets a switch, the feature key `lifecycle.auto_delete`, off everywhere. Before, it began as soon as `OPS_S3_BUCKET` was set, which the runbook asks for before the next hosted release. Off after that release until staff give the key.
- chain-f-lifecycle-1: the key goes to single accounts staff have checked, never to a plan now: a customer's invoice is a record of a type it made, no rule can recognise it, and it would go with the account, against the 7 years of `docs/REQUIREMENTS.md` section 9. The code still accepts the key in a plan, for later. The gap is question C11F-1.
- chain-f-lifecycle-1: chain C's rule (order 591) that an account with a posted financial document is never deleted by the automatic job has one named place in the deletion, right before its last look, which answers "none" today. It is connected after T15D is in `main`. A deletion staff ask for does not ask it. [CHECK S2]
- chain-f-lifecycle-1: nobody told, nothing deleted. An account without a person responsible for payment who has a usable address gets no automatic deletion; staff get the warning `deletion_untold` once its day has passed. This replaces T11F's rule (plan, review round 1) that a recorded `no_billing_user` stands in for a sent notice.
- chain-f-lifecycle-1: switching the key off pauses a waiting automatic deletion instead of cancelling it, and on again never revives it: it is replaced by a new one with a new notice and 7 full days. Off and on again before the hourly job looked leaves the old notice and its day as they were. A deletion staff asked for or took over never looks at the key, the day or the notice.
- chain-f-lifecycle-1: the days are judged on the database's clock. When the server's clock is more than 5 minutes away, the hourly job makes, mails and dates nothing and only withdraws. So a wrong clock can delay a deletion, never bring it forward.
- chain-f-lifecycle-1: the last look of a deletion and the mark that its removal began are one transaction under a lock on the tenant's row, held only for that moment and not while files are removed. This replaces "the gap between the last look of `objects` and the first removal is accepted, not locked" (T11F closing repairs, review (C)). After the mark a deletion runs to its end. [CHECK S2]
- chain-f-lifecycle-1: every deletion, also one staff asked for, keeps the closing it was made for: an account that was reopened and closed again is not deleted by the older request. [CHECK S2]
- chain-f-lifecycle-1: an account whose deletion failed after the line can no longer be reopened, also not after a restore, because part of its data is gone. Staff finish the deletion with `tenants.delete`, and that new deletion asks everything again.
- chain-f-lifecycle-1: a paused deletion holds up neither the drop of old audit months nor a restore, because it may wait for years and removes nothing.
- chain-f-lifecycle-1: a finished restore does not move the day of the deletion: `docs/REQUIREMENTS.md` counts from the closing. Staff give more time with `lifecycle.setRetention`.
- chain-f-lifecycle-1: `me.get` and `billing.plans` do not name the key to customers (`STAFF_ONLY_FEATURES`).
- chain-f-lifecycle-1: no migration: the marks of a paused deletion and of the line are in the `progress` and `cursor` of `platform.tenant_operations`. [CHECK S2]
~~~~


## docs/BUILD_REPORT.md

### 28. at the end of the file, after one blank line

Note: Add the results (verify, K1, the reviews) when they exist; none is stated here.

APPEND

~~~~
## Chain F: the automatic deletion of closed accounts, made safe to switch on (chain-f-lifecycle-1)

The deletion of T11F ran by itself as soon as its bucket existed. Now it is off until staff switch it on for
one account. Without a sent email it deletes nothing, it judges its days on the database's clock, and an account
reopened in time is never deleted. What staff do: `docs/RUNBOOK.md`, "Automatic deletion of closed tenants, and
how to hold it"; how it is built: `docs/ARCHITECTURE.md`, section 13 "Data lifecycle" and "Deleting a tenant as an
operation"; why: `docs/DECISIONS.md`, the chain-f-lifecycle-1 lines.

Deploy: no migration, no variable, no start-up check, no online step. **Automatic deletion is off after the
release until staff give the key `lifecycle.auto_delete` to an account.** Run `pnpm seed:platform` after the
release, else the key cannot be given. An automatic deletion that waits at the release is paused; one that has
already begun to remove data goes on to its end. [CHECK S2]

Open: a customer's invoices are deleted with its account (`docs/OPEN_QUESTIONS.md`, C11F-1), so the key goes to
single accounts staff have checked, never to a plan. The question about posted documents is connected after T15D.
~~~~


## docs/HOWTO.md

### 29. "Add a feature key"

OLD

~~~~
admin app (plans, or an override per customer). `pnpm check` runs `feature-keys`.
~~~~

NEW

~~~~
admin app (plans, or an override per customer). `pnpm check` runs `feature-keys`.
A key that is a switch of the platform and nothing a customer should read (today
`lifecycle.auto_delete`) also goes into `STAFF_ONLY_FEATURES` in the same file: `me.get` and
`billing.plans` then leave it out. A hosted database knows a new key only after `pnpm seed:platform`;
until then setting it is refused with `unknown_feature`.
~~~~

### 30. "Keep a table after deletion"

OLD

~~~~
For a table that must outlive its tenant (posted financial documents, say), in one change:
~~~~

NEW

~~~~
For a table that must outlive its tenant (posted financial documents, say), in one change (it keeps whole tables only: an invoice that is a record of a customer's own type is not kept this way, `docs/OPEN_QUESTIONS.md`, C11F-1):
~~~~


## docs/plan/DATA_MODEL.md

### 31. section 8, "How long things are kept"

OLD

~~~~
| A tenant that closed its account | Deleted 30 days after closing | Staff can extend |
~~~~

NEW

~~~~
| A tenant that closed its account | Deleted 30 days after closing: by staff, or by itself where staff have switched that on for the tenant (`docs/RUNBOOK.md`, "Automatic deletion of closed tenants, and how to hold it") | Staff can extend |
~~~~


## Read and left as they are

- `docs/ARCHITECTURE.md` near 644: the five tables and the migration are unchanged by S1 and S2.
- `docs/HUMAN_TODO.md` 12.T11F-1: about exports only. Item 6.2 (`pnpm seed:platform`) is right as it stands.
- `docs/API.md`: "a closed workspace" is about sign-in to the public API, not deletion.
- `docs/RUNBOOK.md`, "Extend a tenant's grace period": about unpaid accounts, which this never touches. "Extend" for closed ones is the bullet "Give more time".
- `docs/BUILD_REPORT.md`, "Final build, track T11F", and the T11F lines of `docs/DECISIONS.md`: the record of that time. The new lines say what they replace.
- `docs/REQUIREMENTS.md` section 9 (B4, C9), `docs/plan/BUILD_ORDER.md` row 11, `docs/plan/ROADMAP.md` S5, decisions 019 and 025: they say what is wanted, not what runs.

## Contradictions the plan did not foresee

1. **Staff cannot "enter an address".** Plan point 6 and the alert text `deletion_untold` (`packages/server-admin/src/fleet/locales/en.json`) tell staff to give the account a person with an address. No staff procedure writes `platform.tenant_billing.billing_user_id`, and nobody can sign in to a closed workspace. The RUNBOOK text says that it is done in the database; a small staff procedure, or another alert text, would be better.
2. **The plan page offers the key.** `apps/admin/src/routes/plans/page.tsx` lists every key of `FEATURES` but `admin.core` and `staff` (`NOT_FOR_PLANS`), so `lifecycle.auto_delete` gets a switch "On the plan" beside all others, although it must never go to a plan now. Proposal: add it to `NOT_FOR_PLANS`. Then take out the sentence on the plan page in RUNBOOK, the point in THREAT_MODEL and the "Confirm" of 12.T11F-2.
3. **Reopening is by hand in main.** No staff procedure reopens an account, so nothing in main asks `removalBegun`: "can no longer be reopened" is a rule for people until TUI08 is merged. RUNBOOK says so.
4. **REQUIREMENTS section 9 is kept only by staff.** With the key off, a closed account, and an ended trial (C9), stays until somebody deletes it. RUNBOOK and HUMAN_TODO now give staff that task; nothing reminds them (no alert names a closed account whose key is off and whose day has passed).
5. **Order 591 and T11F's design differ.** Design 2.11 and HOWTO "Keep a table after deletion" keep posted documents as files and delete the account; order 591 keeps the whole account. C11F-1 asks the owner; the default follows order 591. The order itself was not found in the local copy of the board, so its content is taken from the plan.
6. **An older mistake, not of this work:** `docs/THREAT_MODEL.md`, track T12G, says "`tenants.delete` deletes the log with the tenant". Since T11F the log is first written to files and kept 7 years. Left as it is, being another track's words.
