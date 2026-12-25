# TWS9S13 · States and events, by the repaired spec

## Outcome

A payment moves only along the table of Q45.905: it can wait for a slow method, come in with another sum, and be disputed without losing its state. Each step of the table calls its handler once, in the transaction that stores the event, and the tenant's admins are told when they have to act.

## Read

- autobuild/SPEC.md: the contract for callers, Q45.903, Q45.905, Q45.906, Q45.909
- packages/server/src/tenant-payments/{types,facts,apply,events,look,refunds,open,rows,purposes,jobs}.ts, routes/payments-pay.ts and its catalog (from TWS9S12), provider/stripe.ts (`readPayment`, `disputeOf`, `aboutOf`), 4531 to 4533; facts.test.ts, apply.test.ts, hook.test.ts, look.test.ts, payments-rig.ts
- packages/server/src/notifications/{kinds,notify,text,render}.ts, tenant-admins.ts, one use of them together (inbox/email/poll.ts, grep `INBOX_CHANNEL_ERROR`); the mail to the admins: domain-events.ts, jobs/billing-notice.ts (the loop and its key), emails/billing-notice.tsx, `canSend` in jobs/notifications-deliver.ts; packages/server/test/isolation-jobs/README.md

## Owns

- the files of tenant-payments/ above and their tests; new notices.ts; 4531, 4533 (only what follows from the state) with their places in packages/db; packages/api-contract/src/contract/payments.ts and procedures/payments.ts (the state and new fields); routes/payments-pay.ts and its catalog (two sentences); apps/client/vercel.json (one header rule) with the check or test that reads it; notifications: new kinds, their texts, the placeholder `{day}`; a mail emails/payment-notice.tsx with its texts and export; tools/stripe-mock (`charge.refunded`, `due_by`); isolation entries; in tools/kpi/payments* only what these changes break; docs/DECISIONS.md

## Rules of this track

- This step rebuilds what TWS9S01 to S08 built against an older spec. The spec that counts is autobuild/SPEC.md; the table in autobuild/PLAN_REVIEW.md, "Replan of 23 December 2026", says what is kept. Code and tests that still fit stay as they are; a test that states an old rule is changed to the new one and named under `Tests changed:` with the requirement that changed it. No other test is removed or loosened.
- The tenant comes from the host, the connected account or the job, never from an input. Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange` (at least one event); ids from `newId()`; times in UTC; money in whole minor units with a currency.
- No card data, key, pay token, address of a payment page or provider event in a log, an audit row, an outbox event or an answer. What a stranger or Stripe causes leaves **only ids and codes** in the audit row and the event: no amount, no name, no e-mail address. Errors are logged only through `scrubError`.
- Never send `application_fee_amount`, `application_fee_percent`, `transfer_data` or `on_behalf_of`. No call to a real provider, no real key; a missing variable switches the feature off and never throws at start-up.
- Every lock on a payment row is `for no key update`, never `for update`; the payment is locked before anything else of it. No call to Stripe while a transaction is open.
- No screen and no browser test. The check `no-crm-code` refuses the words company, contact and deal in `src`.
- Migrations 4530 to 4533 were never merged or applied to a hosted database: change their files **in place**, no 4534. After every change of them: `node autobuild/steps/tws9-db.mjs` (drops what the old files made in the local databases and migrates again, about a second; safe to repeat). Without it the migrator stops with `MigrationChangedError`.
- Decisions: lines `- TWS9S13: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md. A line that an older one contradicts says "replaces ...". Remove no line of a shared document.

## Interfaces

**What stays**: a signed event only says where to look; what happened is read from Stripe and merged under the lock (this is more than "asks Stripe when an event comes too early", and satisfies it). The event's id, the state and the handler are one `commitChange`; a failure stores nothing. Account → tenant → payment as now.

**4531**: out: `dispute_count`, `dispute_state`. In: `received_minor` (default 0) and `received_currency` (what came in; set once), `waiting_at` (set once), `dispute` (null, `open`, `won`, `lost`). `refunded_minor` lies between 0 and `received_minor`. `paid_at` is set when the payment **counts as paid**: our sum came in, or somebody accepted another one (TWS9S14). The state follows from the facts, as a check:

`received_minor > 0`: all given back → `refunded`; else `paid_at` is null → `differs`; else some given back → `partly_refunded`; else `paid`. Nothing came in: `expired_at` → `expired`; `waiting_at` → `waiting`; else `started`.

So a differing sum stays `differs` while only a part of it was given back: nobody has decided yet (DECISIONS line). The guard of 4533 takes `received_minor` as its limit where it took the amount of a paid payment.

**Merging one look** (facts.ts):

| Stripe shows | Becomes | Handler |
| --- | --- | --- |
| paid, sum and currency ours | `received_*`, `paid_at`; also from `waiting` and `expired` | `paid` |
| paid, another sum or currency | `received_*` = what came in, no `paid_at`; the session is taken over also by a row that has none | `differs`; admins told |
| complete, unpaid, not failed; row `started` | `waiting_at` | `waiting` |
| expired, or failed after waiting; nothing came in | `expired_at` | `expired` |
| disputes | `dispute`: `open` if one is open, else `lost` if one is, else `won` | `disputed` when it changed; admins told, for `open` with the last day (`evidence_details.due_by`) |

A session that is not paid and not our sum is still not taken over by a row without one. Another session than the row's is still `session_mismatch`.
**Order of looks.** Facts that only grow are merged from any look. `dispute`, and from TWS9S14 on the refunded sum, can go back, so they count only from a look that **began** later than the last one **whose facts were merged**. A new column `merged_look_at` holds the beginning of that look: `clock_timestamp()` of the tenant's database, read as text with its microseconds before Stripe is asked, by every caller of `applySnapshot` (events.ts, look.ts, refunds.ts), and compared under the lock. A stored time that lies ahead of the database's clock counts as old. What the dropped look knew when it began, the later one read too.
`looked_at` stays what it is, "last tried", for the choice of the daily run, and is **never** compared: `markLooked` writes it after a look that failed, and a `mismatch` writes it too. Neither learned anything, so neither may touch `merged_look_at`; else a good look that began before them would lose its dispute or refund, while its event is stored and answered 200.

**PaymentRow** gets `receivedMinor`, `receivedCurrency`, `dispute`; the state loses `disputed`, gains `waiting`, `differs`. The answer of `payments.refund` follows. A caller that records a sum after an accepted difference needs the currency too, which the spec does not name (DECISIONS line).

**Events**: `charge.refunded` is one more type that causes a look (keep `refund.*` and all `charge.dispute.*`). Any other type about a payment of ours that our own tables can name (session, intent, `erp_payment`; no question to Stripe) is noted in `payment_events` and changes nothing. An event about nothing of ours, and account events, leave no row in the tenant (DECISIONS line). Payloads and audit rows of apply.ts and look.ts lose `amountMinor`, `currency` and the sums of refunds: ids and codes only.

**The pay page** says for `waiting` that we wait for the payment, and for `differs` that the money came in and the seller looks at it; both with the way back.

**An account whose access was taken away**: `closed` as now. A look that Stripe refuses with `account_revoked`, while `payment_account_find` says the account is `closed` for a day, ends an open payment: `expired` and its handler. Younger: the next look is that moment. Not `closed` (a wrong key of the platform): as now, daily. An account only disconnected by its tenant is still asked, because Stripe answers.

**Looks go on for `waiting`** as for `started`: look.ts, the index, overdue looks, and the alarm after 14 days.

**notices.ts**: `tellAdmins(tx, { paymentId, code, day })` queues the job `payments.tell` (feature `core`) in the same transaction; the job reads `tenantAdmins(tenantId)` and tells each, once however often it runs. `notifications.inbox` and `notifications.email` are off unless granted, so:
- With `notifications.inbox`: `notify` (kinds `payments.differs`, `payments.dispute`, `payments.dispute_closed`; feature `core`; defaults inbox and instant e-mail). The subject holds ids, code and day; `{day}` in a text is that day.
- Without it: a mail straight to every admin, by the way the platform's own warnings take (domain-events.ts, staff-access.ts, jobs/billing-notice.ts): `sendEmail({ ...message, platform: true, tenantId, idempotencyKey })` with a key of tenant, job key and user; every admin is tried, then a failure is thrown and the job repeats. The message is made like `billingNoticeMessage`; it names the workspace, what happened, the payment's id, the last day, and "look in Stripe": no name, no e-mail address and no sum of a customer.
- No mail can leave the process (`canSend` of notifications-deliver.ts: neither `RESEND_API_KEY` nor `FAKE_INBOX_DIR`; move it to one place and use it twice): nothing is sent, the operators get one alarm `mail_not_configured` through `reportError`, and the job ends. Nobody is told "sent". A tenant without any admin: the same with `no_admin`.

**The spy in hook.test.ts** ("is refused before anything is read") sees nothing, because `platformApi()` is a new object at each call. Replace it by something that fails when the account is looked up before the signature is checked; try it by moving the check, and say so.

**The referrer rule on the hosted app.** apps/client/vercel.json sends `Referrer-Policy: strict-origin-when-cross-origin` for `/(.*)`, the API included, and may override the `no-referrer` the pay route sets (Q45.908; found by the reviewer of TWS9S12). Add a rule of its own after it, source `/api/pay/(.*)`, with `Referrer-Policy: no-referrer`; leave the `/(.*)` rule as it is (packages/server/test/security/F-07-headers.test.ts checks its exact values). First check in Vercel's documentation which value wins when two rules name the same header, and write the answer with its address in the report; if the later rule does not win, use the form that does.

## Done when

- a test reads apps/client/vercel.json and finds `no-referrer` as the value that holds for `/api/pay/<token>`, and the old value for every other path; F-07-headers.test.ts and `node tools/verify.mjs --only check` pass unchanged

- facts.test.ts: each line of both tables, in every order of two and three looks the same end; a look that began earlier changes neither dispute nor anything back; money after `expired`
- apply.test.ts, hook.test.ts: each line of the table in the spec from the signed event to state, handler, event row and notice, once with repeats and swapped; other event types; two tenants; ids and codes only in audit and outbox
- look.test.ts: a lost event of a waiting payment; access taken away, before and after a day; not closed; a disconnected account is still worked off
- a look that began first is stored after a look that failed, and after a mismatch: its dispute counts, in both orders
- open.test.ts: the page for `waiting` and for `differs`
- the job `payments.tell` for a tenant as it is made by default (no notification feature): each admin gets one mail, also when the job runs twice and when one address fails first; with `notifications.inbox` one notice and no second mail; without a mail provider one alarm; its isolation entry
- `pnpm test packages/db/test/payments-tables.test.ts packages/db/test/tenant-tables.test.ts packages/server/test/tenant-payments packages/server/test/procedures/payments.test.ts packages/server/test/isolation/tables.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/jobs.test.ts packages/server/test/notifications packages/server/test/jobs packages/api-contract tools/stripe-mock tools/kpi/test/payments.test.ts` passes, and the dry run of KWS20 shows 0 for every count
- the gate's commands exit 0, and the report has `Verify: exit 0`, `Tests changed:` and `UI deferred:`

## Commands

`pg_ctlcluster 16 main start`, then `node autobuild/steps/tws9-db.mjs`, then the tests of this step. Then at the same time, as they share no database and no port:

```sh
bash autobuild/steps/tws9-par.sh 'node tools/verify.mjs --only typecheck' 'node tools/verify.mjs --only lint' 'node tools/verify.mjs --only check' 'node tools/kpi/payments.mjs --only KWS20 --histories 150 --dry --gate'
```

Last, when every file is final, one full verify in the background, with nothing edited meanwhile (15 to 25 minutes): `bash autobuild/steps/tws9-verify.sh TWS9S13`. The same command again waits on, until `VERIFY-END` shows; `--new` starts another run.
With `VERIFY-END exit 0` the report gets the line `Verify: exit 0 in <n> s`. A failing test of another track: run it once more; if it fails again, `STATUS: BLOCKED` with both outputs. Never raise a limit, skip or loosen a test.

## For the reviewer

You did not see the work. Can something be delivered without money, or money come in without a trace, or without the admins of a tenant with default features hearing of it? Put the events of one payment in every order you can think of. A handler that throws, a process killed inside it, two looks at once, an older look stored last. What can the owner of the account cause with a session of their own; what a leaked webhook secret? Is a person's word anywhere in an audit row or event?
If you changed a file, run this step's tests and the command with `tws9-par.sh` until they pass; you do not run the full `pnpm verify` (TWS9S10 runs it on the final code).

## Out of scope

- `acceptPayment`, the refunded sum from Stripe, `refund.failed` (TWS9S14). New kinds of histories in KWS20 (TWS9S15).
