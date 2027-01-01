STATUS: DONE

## Done when

1. `node autobuild/steps/tup2-checks.mjs cases packages/server/test/personal/canary.test.ts 'canary way=24' 'canary complete:=3' 'canary log:=3' 'canary own:=2'`: exit 0, `45 cases of packages/server/test/personal/canary.test.ts passed; canary way=24, canary complete:=3, canary log:=3, canary own:=2`. There are 33 ways, 5 cases `canary complete:`, 4 `canary log:`, 2 `canary own:` and 1 `canary quiet:`. Alone, with the start of the test run, it took 84 s (bound: 120 s).
2. `node autobuild/steps/tup2-checks.mjs cases packages/server-admin/test/restore/personal-values.test.ts 'own values and the workspace=7' packages/server-admin/test/export-delete/personal-layer.test.ts 'full export=5'`: exit 0, `16 cases of packages/server-admin/test/restore/personal-values.test.ts, packages/server-admin/test/export-delete/personal-layer.test.ts passed; own values and the workspace=7, full export=5`. 22 s.
3. `node autobuild/steps/tup2-checks.mjs whole TUP2S06 TUP2S07`: not run by me, it is for after the review.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, one after another on the finished files: `verify: pnpm typecheck ok in 62.6 s`, `verify: pnpm lint ok in 21.7 s`, `verify: pnpm check ok in 133.2 s`.
5. The lines of the gate note follow.

Verify: shared run of TUP2S08, not run yet

Rule 14: platform code (isolation, permissions, our own tables), nothing generic, so no registry was searched. Reused in the canary: the world, the inputs and the list of procedures of the isolation suite, the sweep and own-field helpers of `packages/server/test/personal/`, `captureOutput` and `tenantRows` of the connector tests, the payment mock. Reused in the restore test: `restoreKit`, `seedRestoreTenant`, `appliedEntries`, `exportFile`, `untar`, `tableLines`.

Ways: 33. By caller: the colleague of the same role 31, the admin 31, another workspace 31, another workspace with the ids of this one 31, the member themselves (their own exports, reports, prints and the like) 29, an API key 7, a customer of the portal 1. Every procedure that reads is run besides by the colleague and by the admin, whatever the ways say.

Left out: 101 entries of `LEFT_OUT` in `packages/server/test/personal/canary-ways.ts`, each with its own reason; those that read are run and searched all the same. By group: set-up of the workspace, its look, addresses, mail, sign-in and modules (`branding.*`, `design.*`, `domains.*`, `emailDomains.*`, `emailSenders.*`, `emailSettings.*`, `emailSuppressions.*`, `settings.*`, `shell.*`, `signin.*`, `signup.*`, `portalDomains.*`, `portalSettings.*`, `tenants.*`), which answer settings; the configuration (`builder.*`, `formulas.*`), which the own fields are no part of; money (`billing.*`, `payments.*`, `finance.*`, `money.*`, `limits.*`), which answers plans, sums, rates and counts; keys and outside systems (`apiKeys.*`, `connections.*`, `webhooks.*` but for what is sent and its history, `workflowHooks.*`, `push.*`, `schedule.calendars.*`, `schedule.calendly.*`, `schedule.settings.*`), which answer set-up; what the caller brought themselves (`intake.*`, `importSchedules.*`, `assistantFiles.*`, `voice.*`, `files.uploadStart`, `files.uploadComplete`, `knowledge.*`, `inbox.test.receive`), which answers it or its state; settings of a person or a device (`assistant.*`, `notifications.*` but for the list, `offline.*` but for the copy and the answer, `device.settings*`); changes that answer an id, a state or `ok` (the rest of `inbox.*`, `members.*`, `org.*`, `portalUsers.*`, `comments.remove`, `records.importCancel`, `records.uniqueRecheck`, `screens.sharedRevoke`, `ai.actionDismiss`, `ai.conversationRemove`, `workflows.cancel`, `workflows.check`, `workflows.retry`); visits of the support staff (`staffAccess.*`). Not run either, and no procedure: the script of a workflow, as no workflow has a script step; the automatic reply of the inbox to a customer, which needs its settings and a delayed job; own fields in the assistant's chat, which is TAS6's and not in `main` yet. That a change confirmed through the assistant's own door (`runAction`) gives the admin no row is in the case `canary quiet:`.

Restore: seven cases, each in a workspace of its own but 3 and 4, which look at one restore. A restore brings back the field and the value of the point and takes away those made since. A value on a record that stays deleted is back as a row, is answered to nobody, gets `lost_since` at the next sweep and is deleted by a sweep 31 days later. What was erased since is back when a hook of the restore runs, and `forgetPersonalIn` and `erasePersonalOnRecordIn` in such a hook take it away again. Both hooks are registered by the test alone: until T12I registers one in the product, a restore does bring erased own values back.

No leak was found, and no product file is changed.

Planted by me and taken back (`git diff` of `packages/` is empty). Several were planted together, so a red case is not always of one fault alone:

- Own values in the answer of `records.get`; an own label in the detail of `personal.changed`; the values in a log line of `values.set`; `values.get` without the record store; own labels in the CSV export; own values in an approval and in the comments. Red: ways 2, 8, 15, 19, 20, `canary complete:` for the colleague and the admin, one `canary own:`, three `canary log:`.
- Own values in the offline answer; own labels in what the chat's list tool gives, in a print and in the text of a notice. Red: ways 11, 18, 19, 22, `canary complete:` for the colleague and the admin, one `canary log:`. With only three labels planted, 11, 19 and 22 stayed green; with all of them they were red. The world has own fields of other tests too, which carry no mark.
- A new procedure in the contract: `canary complete: every procedure of both contracts ...` red, naming it.
- A control that is always true, in the way of the CSV export: `canary complete: the control of every way ...` red.
- The counts of own things left in a restore's row by `audit.list`: `own values and the workspace 4` red.
- Not shown: a leak planted in what a webhook sends did not reach the message, because the place I chose has no database handle, so that way's case has not been seen red.

Deviations: the cut of a restore's row is made by `audit.list` and not by the reader of `@erp/db`, so case 4 of the restore reads through `audit.list` as the workspace's admin. Case 2 runs the batches of a real deletion over `tenant_fn.purge_order()`, not the whole operation. In case 5 the sweeps before the restore delete the value first, so that the row can only come from the restore. The world has own fields on a conversation, a lead and a meeting too.

Skipped: none.
