# TUI26S04b · The line of the deletion

Depends on: TUI26S04a, TUI26S06, TUI26S04c. The spec is `autobuild/SPEC.md`; its decisions D1 to D18 are not reopened here. Protect the paying customer first: a wrong shut is worse than a day of free access.

## Outcome

The lifecycle that exists deletes an ended workspace on its day without ever having closed `/billing` before it began to remove, and never one that was just paid for. Where the key `lifecycle.auto_delete` is off, which is everywhere, nothing is deleted by itself.

## Gate note

- **The gate** runs this step's checks from `autobuild/plan.json`: its own test files, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Run each yourself before you report. **Never `pnpm verify` here**: over 5,000 s.
- **The whole run** is GitHub's, on the pushed head at the end of the group S03b, S04a, S05, S06, S04c, S04b (this step ends it). The track session does all of it (`autobuild/archive/TUI26/handoff/WHOLE_RUNS.md`); you do not push, wait or write its line. A gate that says "no line" is the track session's to answer.
- **Tests:** `pnpm test <file> <file>`, never a vitest project by name (`--project node` alone leaves out more than half of the server tests). Nothing in the foreground over ten minutes: `kpi:*` and slow suites detached, output in `.tmp/`, and you read its end.
- **At the same time on 4 CPUs:** typecheck and lint may run beside one database test. One at a time, because they share the local database, fixed ports or the browser: tests of `packages/db`, `packages/server`, `packages/server-admin`, every `kpi:*`, `pnpm test:e2e`, `test:a11y`. `--only check` beside none of these.
- **Rules:** git only to read; never `autobuild/ab.mjs`, no `playwright install`, no other agent; stop every server you start. No test, check or limit weakened, skipped or retried. An older test changes only where it asserts what this brief changes: one line at the end of `docs/DECISIONS.md` (`- TUI26S04b: ...`): the file, what it said, what it says. The repository is public: no secret, no real address, no recipe for an attack.
- **Report** `autobuild/reports/TUI26S04b.md`: line 1 `STATUS: DONE` or `STATUS: BLOCKED`; a line `Verify: whole run of the group owed`; a line `Deploy: ...` (`none`, or what the release does); each changed line of `packages/server/src/billing/events.ts` with its reason, or `events.ts: untouched`; last `## Closing block`, one line each: `Decisions`, `Fields and names for later steps`, `Changed older tests`, `Plan changes needed`, `For the chain session` (`none` where there is nothing). Later steps read only that block.
- **The reviewer** did not see the work, reads the spec's decisions first, tries to shut a customer who pays, and names every changed frozen file by its full path.

## Read

- autobuild/SPEC.md D1, D7, D8, D14, R4, R5 and "Where a requirement cannot hold as worded"; the closing blocks of the reports of S01a, S01b, S03, S04a and S04c
- packages/server-admin/src/lifecycle/{auto,notice,delete}.ts with their head comments; in delete.ts above all 887-1203, 1250-1271, 1409-1498 and 1563-1660 (track T15D changes this file: when its work came with main, look the lines up by name); alert-rules.ts:257-497; operations.ts:160-200; packages/server-admin/src/tenant-lock.ts
- packages/server-admin/src/procedures/reopen.ts:38-130 (`endDeletions`, `sendWaitingEvents`); payments.ts:1-45 and 80-100 (`closedTenant`)
- packages/server/src/billing/open-checkout.ts:1-60 (races 3 to 10) and 140-330 (`afterPayment`, `openOnce`); checkout.ts:225-290; packages/server/src/procedures/billing.ts:190-222; packages/server/src/middleware/host.ts:95-103
- packages/server-admin/test/lifecycle/{support,delete-support}.ts, line.test.ts

## Owns

- packages/server-admin/src/lifecycle/**; packages/server-admin/src/procedures/reopen.ts, only to share `sendWaitingEvents`; procedures/payments.ts, only who counts as closed; packages/server-admin/test/{lifecycle,export-delete}/**, test/revenue/deletion.test.ts, test/payments-cancel.test.ts
- packages/server/src/billing/{open-checkout,checkout}.ts and the package's index, only to export what judges and expires a stored session, and to answer a closed workspace; packages/server/src/procedures/billing.ts, only that answer in `checkout`; packages/server/test/billing/{checkout-once,procedures}.test.ts; packages/server/src/experiments/goals/revenue.ts, its comment
- docs/DECISIONS.md, new lines at its end

## Do not change

- The key and that a plan never counts for it; the 7 days of notice; the holds of staff and of posted documents; the order of the phases; the certificate; `tenants.delete`, which goes on asking for a closed workspace; `billing_subscription_save`; packages/api-contract/** and packages/server/src/advertising/**. No migration: a proven fault of the SQL of S01a or S01b is `STATUS: BLOCKED` with the failing case.

## Interfaces

- D8, points 1 to 8, as written. "Gone" and its day come from the one fragment of S04a, with "or shut and ended" beside the status `closed` in auto, notice, delete and the alert rules (there also the joins on `status = 'closed'` of `deletion_refunds` and `deletion_advertising`). The key is asked before the function, in a `case`. `gone_at` stands for `closed_at` in EVERY comparison (D8.7): `heldSql` (auto.ts:103-106), the stale withdrawal (auto.ts:186), `closed_since` (delete.ts:950, 983, 985), the closing that is compared, the order of the candidates, the alert rules; the report lists each `closed_at` left in lifecycle/** with its reason.
- The stored Checkout session is judged by the code of `afterPayment`, not by a copy: the old, paid one whose subscription has a row that is not `incomplete` is over, and the deletion goes on.
- **A new payment page** for a workspace that is closed by now: `billing.checkout` answers `NOT_FOUND`, as every route does for a closed workspace and `billing.portal` for one without a customer. No new code, the list in api-contract stays. Never `payment_processing` or `has_subscription`: nobody paid. Not five rounds and an error as today; the session just made is expired, a stored one is not handed out.
- The cursor remembers that this deletion closed the workspace. Mark and closing, and taking both back, are each one transaction with the lease-fenced checkpoint. **One helper takes both back**, and no place clears the mark by itself any more: the workspace's database proven open (`TenantNotClosedError`, delete.ts:1608-1614); then, found by `endWritesUnless` (1616-1651), open refunds and advertising money (`waitForRefunds`, `waitForFunds`, which save by themselves today), documents, kept rows, each also where it ends `failed`; a posted document; and `bought`. `closed_at` is `gone_at` to the microsecond, so the later looks see the same closing.
- One more answer of `endWritesUnless`: `bought`, a current subscription found in the platform database after the closing. The mark and the closing are taken back and the deletion ends `not_closed`. After every closing that is undone the waiting events are sent again as `tenants.reopen` does.
- The notice has its own words for an ended workspace in `lifecycle/locales`, with the link to `/billing`.

- `payments.refunds.open` and `.cancel` work for a workspace that is closed or gone (`closedTenant`, also asked again under `cancelRefund`), else `not_closed` as today: a deletion of a shut one waits for the same refunds, and staff must be able to end them. S06 shows them there.
- D14: TADY (prepaid advertising money) is merged. Its settling in `check` and before the line runs for a workspace that is only shut too, and a deletion it holds takes our closing back like the other holds (D8.6), with a test.

## Added on 31 December (D19)

- **A closed workspace that is still charged.** Closing does not end the subscription at Stripe, and since D19 each new paid period puts the deletion off, so it would be charged and never deleted. The hourly part gives the running subscription of a workspace of status `closed` an end at the end of its paid period, once, through what S03 and S03a built for ending (`billing_end_wishes`; no second way to Stripe), whether or not `lifecycle.auto_delete` is on; a workspace opened again in between is left alone, and staff read of a refusal through `billing_end_refused`. Rolling release: one closed before the release is met by the same rule.
- **The deletion must not put itself off** (money and access review of part 1, finding 1). A closed workspace with an `unpaid` subscription and no debt clock: the deletion's `check` ends that subscription, `auth_subscription_save` writes the hold of D15 (14 days from now), and 5996 takes a dated hold into the day, so the deletion ends `extended` and comes about 97 days later. A dated hold written after the closing gives a closed workspace no day (new migration 5999, `workspace_end` alone; 5997 is used). Red before: the end of that subscription leaves `delete_at` as it was; no case may get an earlier day than without that hold.
- **Cost** (finding 2, to be weighed, not promised): `platform_api.billing_advance` computes the state of every workspace that ever ended on each call: 0.94 s with 3,000 ended of 20,000. If the candidates can be narrowed without a missed one, do it here with a measured before and after; else one line in the report.

## Beside chain E's repairs 18 (orders 1308 and 1311)

- They are merged, and the join is repaired (docs/DECISIONS.md, "TUI26, joined with repairs 18"; migration 5997). `tenants.close` ends the subscriptions at Stripe itself (`endSubscriptions`, packages/server-admin/src/lifecycle/closing.ts; `endForClosing`, packages/server/src/billing/closing.ts, mark `closing_end`). So the point "A closed workspace that is still charged" above is left for a workspace closed BEFORE them, and it goes through `endForClosing` and the staff's note of a closing, not through `billing_end_wishes` (which waits while a workspace is closed): `closedByUs` finds only those with a note today, and the rest are named by the alert `billing_closed_charged`. Read first whether ending them by themselves contradicts a decision of chain E (docs/DECISIONS.md, "Keeper repairs 18"); if so, leave them to the alert and say so in the report.
- The deletion closes a shut workspace at the line (D8). That closing is not one by staff: decide and say in the report whether its subscriptions, all over by then, need `endSubscriptions`, and whether "closing asked" may be noted, for that note holds back mails and the sweep until it is settled.
- The tests of D15 are compared with its debt clock: nothing is owed here.

## Done when

- closed while its subscription runs: one end asked for at Stripe, none twice, the deletion due `keep_days` after the last paid period; opened again before the hour: nothing asked

- every check of the step passes, the slow suites of the lifecycle among them
- `workspace_end` goes by the time of the database, so a test's own clock makes no workspace gone: the subscription is dated against the database's time (`clock_event_at` too, or `gone_at` is now), and the tick's clock and `databaseNow` move with it
- `ended.test.ts`: key off: nothing is made or mailed after 200 days (the only place that proves this); key on: queued and mailed 7 days before, once, with the right day; day 89 nothing goes, day 90 it goes; a debt that began after the end: it waits for what an open debt or refund makes a closed one wait for
- `ended-line.test.ts`, bought: in each phase before the line; saved between the closing and the first removal; each time ended `not_closed`, open, every row there
- the same file, the payment page: open at the line: expired first; paid with no row, or `incomplete`: waits, and then ends; the old paid one of the first purchase: goes on; Stripe silent: waits; a new page asked for after the closing is `NOT_FOUND`, without an address, through the procedure too, and nothing payable is left at Stripe
- each of the seven ways above, found after the closing, gives the workspace back to `/billing`: status, mark and cursor in one transaction, proven by a death right after it, and one that staff had closed stays closed; a runner that dies between closing and removing goes on once
- staff's date given while the deletion waits: it ends `not_closed`, or `extended` where only the day moved; no `closed` mail between the line and the end
- a waiting deletion of a shut workspace cancelled by staff, and one stopped for posted documents: the next hourly run makes nothing, in each case; paid and ended anew afterwards: a new one is made
- `payments.refunds` for a shut, ended workspace whose deletion waits: listed and cancelled; for one that is open, or shut for a debt: `not_closed`
- the tests that stood before pass; each changed one is named

## Out of scope

- Switching the key on; deleting anything by a new way; staff's pages (S06).
