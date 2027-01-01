# TUI26 part 1: money and access review

Reviewer: independent, did not see the work. Reviewed: `git diff 2efc83bb8f dc1d3a6d59 -- . ':!autobuild'`
(132 files) in the worktree at head `dc1d3a6d59`. Judged from the code and from SQL run in a database of my
own (`tui26_review`, all platform migrations applied); the step reports were not used as proof.

## Verdict

**May be merged, with four conditions.** I found no way to charge a customer after he cancelled, to shut a
customer who pays, to reach another tenant, or to lose data before the promised day. No product file was
changed by this review: nothing I found was both wrong and small enough to repair blind (see "What I did not
run").

Conditions:

1. **The database suites pass on this head once the shared database is free.** I ran none of them, as
   ordered: `pnpm test` of `packages/db`, `packages/server`, `packages/server-admin`, then `pnpm verify`. My
   judgement of the SQL rests on reading, on body diffs by script and on my own scenarios, not on those suites.
2. **`lifecycle.auto_delete` stays off for every workspace until S04b is merged** (already ordered in
   `docs/HUMAN_TODO.md` 12.T11F-2). Finding 1 and answer 8 are live only where it is on.
3. **Until S06, staff delete by hand only from `deleteAt` of `lifecycle.retention` on** (`docs/RUNBOOK.md`,
   "When to delete"). The mails now name that day to the customer, and the deletion by hand checks no day
   (decided in D8; note 3 below).
4. The trial in a Stripe test account before the release that the spec already asks for (a `cancel_at` on an
   `unpaid` subscription). Known and accepted; named only because nothing here could stand in for it.

## Findings

No finding of severity MUST or HIGH.

### 1. LOW, not repaired (ground of S04b): the automatic deletion puts itself off by about 104 days

Where: `packages/db/migrations/platform/5996_closed_paid_days.sql`, the exception of a subscription nobody
paid for, together with the D15 hold that `platform_api.auth_subscription_save` writes (5990, 5995).

What happens: a closed workspace has a subscription that Stripe gave up (`unpaid`), no debt clock ever ran for
it, and a paid period is noted (`paid_until`). The deletion's `check` ends that subscription at once. The save
of that end writes the hold of D15 (now + 14 days, the first we hear of the debt is the end). The exception in
`workspace_end` rightly leaves the end itself out of the last paid day, but then takes the dated hold into the
day (`greatest(v_paid, nullif(b.end_hold_until, 'infinity'), ...)`), so `delete_at` jumps to now + 14 + 90 days.

Proof (my database, inside `begin ... rollback`): workspace closed 100 days ago, subscription paid until 110
days ago, then `unpaid`. `delete_at` before the end: 2026-12-21 (passed). After the end at once: 2027-04-14.
A sweep of 96 variants (paid period noted or not; staff date none, grace later, shut later, shut passed; debt
clock known or not; hold none, dated, without a day; end now or by a day that had come) moved the day in 6,
all later, all with "no clock, paid period noted, end at once". **None moved earlier.**

Effect: an automatic deletion ends `extended` and is made anew about 97 days later. Data is kept longer, never
shorter; nobody is charged. It can only happen where `lifecycle.auto_delete` is on, which is nowhere, and a
deletion staff ask for does not look at the day.

Why not repaired: the remedy replaces a body that a model test (`packages/db/test/platform/ended-workspace.test.ts`)
checks life by life, and I may not run it. Safest small remedy, for S04b, as migration 5997 or in S04b's own:
in the exception of 5996 leave out a dated hold that was written after the closing
(`b.end_hold_at > v_closed_at`), since a closed workspace is open for nobody and no mail named that day; or
write no D15 hold at all in `auth_subscription_save` while the workspace's status is `closed`. Red-before test:
the scenario above, expecting `delete_at` unchanged by the end.

### 2. LOW, note: the minute's pass now looks at every workspace that ever ended

`platform_api.billing_advance` (5991) takes as a candidate every workspace with a `canceled` subscription and
none running, and computes `billing_state` for each, on every call. Measured with 20,000 workspaces of which
3,000 had ended: 0.94 s per call (`billing_notices_claim(200)`: 0.79 s; `billing_ends_to_check`: 5 ms). It grows
with the number of former customers, which part 1 never deletes by itself. No harm at today's size. Remedy when
it matters: leave out those stored `shut` whose `end_hold_until` is null and whose `shut_until`/`grace_until`
are not in the future (nothing can change for them but by a write that the sweep sees anyway).

### 3. NOTE (decided, D8; no reopening): the deletion by hand checks no day

`tenants.delete` refuses nothing, as before. New in this part: the page and three mails tell the customer
"kept until <day>". Between this merge and S06 the only guard is the RUNBOOK sentence ("The deletion by hand
does not check the day, so you do"). It does not break a requirement, so the decision stands; it is condition 3.

### 4. NOTE: an end that staff set at Stripe on a running subscription can be taken back by the customer

`resumeWorkspace` clears whichever of Stripe's two end fields is set on every subscription that runs. The page
shows such a workspace as cancelled with "take back". He is charged again only because he asked, so no fault;
staff who want a customer ended must not rely on a cancel date at Stripe alone. An end staff set on the older
`unpaid` subscription is never touched (`billing_end_next`), as D18 says.

## The eight answers

### 1. Money

No fault found. What I did to break it:

- **Charged after cancelling.** Read `cancel.ts`, `end-wish.ts`, `ask-end.ts`, `stripe.ts` whole. The running
  subscription gets `cancel_at_period_end`; a day of its own goes with `proration_behavior: 'none'`; one left
  behind (`unpaid`/`paused`, no debt possible) is ended at once without final invoice or proration (Stripe's
  default, nothing asks for more). Advertising: `advertising/funds/job.ts` starts no try and no renewal for
  stage `shut`, and rule 5 gives exactly that stage. An open invoice of a `past_due` subscription can still be
  collected by Stripe's retries after the cancellation; the dialog says so ("The open invoice stays owed").
- **Charged twice / two presses / lost answers.** Keys `end:<field>:<sub>:<token>` and
  `end-again:<field>:<sub>:<triedAt>`: a second press with the same row token replays; a key whose result was
  undone since gets a new token by saving what Stripe has (`newKey`). The client sends one call at a time
  (`sending` ref in `end-call.tsx`) and after a lost answer reads the status instead of saying that nothing
  happened. `billing.cancel` carries the day the customer saw; another day refuses (`changed_meanwhile`).
- **Lose paid days.** SQL: cancelled to the period's end, end passed, Stripe's end, buy again (open to the
  end, shut from Stripe's own end, all end columns null after the new plan). A row still `active` or `trialing`
  whose planned day passed 2 hours and 20 days ago stays open and is put on the list of ends to ask Stripe
  about: nobody is shut by our row alone. Cancelled at once with 20 days of a paid period left: open to that
  day (D2).
- **Paid after Stripe gave up, both orders, and twice** (S02d case 1): payment then end, end then payment,
  each event delivered a second time: open to the end of the period he paid, `cancelled` false, the same after
  the repeat. Never paid: 14 days from the end, once; a second `unpaid`, `past_due` between, a second end: no
  new days.
- **Older unpaid subscription beside a paid one** (D17, D18): debt clock, another plan, cancel, end, debt paid
  after the end: shut while owing with "paying opens for 14 days", open 14 days after the payment, the
  subscription that runs again ends on its own period's end, the wish is dropped.
- **Which invoice** (D16): `paid-period.ts` takes only lines of the subscription's own price with a net above
  zero and a period; a zero invoice, a proration and a one-off give none; a lacking answer fails the event
  after the clock had its turn, so it is delivered again. `billing_invoice_paid` only moves a period later,
  and with a tenant given writes only for a row of that tenant.
- **Debt vanishing.** Rule 2 holds while a clock runs unless everything is over and nothing is owed;
  `invoice.voided`/`marked_uncollectible` (`given_up`) stop the clock without the 14 days. No other path found.
- **Plan change.** `change.ts` is not changed and already reads both end fields (`endOf`).
- **Refunds, seats.** Not touched by this part; a refund takes no paid day away (in the customer's favour).
- Not judged: what the real Stripe answers (see the end).

### 2. Access

No fault found.

- **A paying customer shut.** The release-day simulation below: no state changes. Rule 5 is reached only with
  no `active`/`trialing`/`past_due` row; a row still current past its planned day stays open.
- **A shut one getting in.** Rule 5 answers state `shut`, stage `shut`: the same stage as a debt, so every
  gate that exists reads it (`middleware/stage.ts`, portal, jobs, webhooks, workflows, imports, inbox,
  assistant, offline, SSO: 26 files read the stage, none was changed to let more through). API keys cannot
  call lock-exempt procedures (meta rule `public-api`).
- **Who may cancel or take back.** `billingUserOnly` on the server: `t.runtime.billingUserId === t.user.id`
  and no support session (`t.actor.staffId`). Not an admin right, not an API key, not the assistant (rules
  `cancel`/`resume` are class `never`).

### 3. Tenants

No fault found. Query on `pg_proc` for all 45 functions of 5990 to 5996: every `platform_api.*` one is
security definer with `search_path = pg_catalog, platform, pg_temp` and execute only for `erp_migrator`,
`erp_admin`, `erp_client` (none for PUBLIC); every `platform.*` helper is not definer and for `erp_migrator`
only, but `billing_only_back` and `subscription_last_day` (also `erp_admin`, which the trigger on staff's
dates needs; proved by running staff's writes as `erp_admin`). `billing_end_checks` and `billing_end_wishes`:
no right for `erp_client`. Every function takes the tenant id or finds the row by subscription id and tenant
together. The alert `billing_end_refused` names the tenant and its own subscription to staff only; the report
`billing:paid-period:<code>` carries the invoice id alone. No mail or answer to a customer carries another
tenant's id or address.

### 4. The 90 days

No path found that deletes before the day, with one named limit (note 3: by hand).

- `keep_days = greatest(90, or 30 for a card-less trial that never subscribed, closed_keep_days)`:
  `setRetention` and the column cannot go under it.
- The hourly run: `dueSql` still wants status `closed` and the workspace's own key; `mayDelete` reads
  `delete_at` anew at each look; a queued deletion whose day moved more than 7 days ends `extended`. A
  workspace that is only shut is never deleted by itself in this part.
- 5996: 96 variants (finding 1) and the two closed cases (subscription still charged: day = period end + 90,
  moving on; unpaid subscription ended by the deletion): the day never moved earlier. The exception of a
  subscription nobody paid for can only be reached by a `canceled` row with `period_unpaid` that ended after
  the closing; it then never answers earlier than closing + 90 days and the last paid day + 90 days.
- Staff's dates as `erp_admin`: a later date survives the stop of a clock; taking a date back shuts and sets
  `gone_floor` to now, `delete_at` to now + 90 days.

### 5. Bodies replaced

Each replaced body was extracted by script and diffed against the last body before it. Eight functions of
before the track are replaced (checked against every earlier migration file): none lost a rule.

| Function | From | To | Result |
| --- | --- | --- | --- |
| `platform_api.billing_state` | 0641 | 5990 | only additions: `stable`, `rows 1`, the look at `subscription_end`, `and not v_ended` in rule 2, rule 5 |
| `platform_api.billing_clock_save` | 5981 | 5990, 5993 | only additions; 5993 drops the four-argument form and makes one with a fifth defaulted, in one transaction, grants given again |
| `platform.billing_clock_turned` | 5985 | 5990, 5995 | the stop keeps later staff dates only while the workspace is over, else clears both as before |
| `platform_api.billing_checkout_store` | 5980 | 5992 | only the refusal of a closed workspace |
| `platform_api.billing_advance` | 0644 | 5991 | only the candidates widened |
| `platform_api.auth_subscription_save` | 0642 | 5990, 5993, 5995 | the insert and update of 0642 kept; `cancel_at` kept when the caller does not name it |
| `billing_notices_claim`, `_claim_region` | 0644, 3110 | 5991 | old rules kept in `billing_notices_take` |
| kind check of `billing_notices` | 0644 | 5991 | the five old kinds kept, two added |

Inside the track: `workspace_end` 5990 to 5996 adds only the block for a closed workspace; `billing_end_hold`
5990 to 5993 to 5995, `billing_debt_paid`, `billing_debt_settled`, `auth_subscription_save` 5990 to 5993 to
5995 read side by side with their diffs. The triggers `billing_notices_day_named` and
`tenant_overrides_end_moved` are new; no older trigger was replaced. S02d's two cases and S02e's three (D15)
were run in SQL (answer 1): the whole paid period in either order; `cancelled` false after a debt paid past
Stripe's own end; 14 days from the end when no mail had named a day; `billing_end_told` marks the day as
named (`day_stands`); a repeat starts nothing anew.

### 6. Release

No fault found.

- **Existing workspaces.** Twenty kinds planted as rows of before the release (triggers off), then the data
  statements of 5990 and 5993 run: paying, cancelled to a day in 10 and 25 days, ended 40 days ago with and
  without a debt, `past_due`, `unpaid` with and without a clock, both trials, closed, ended beside a new plan,
  `canceled_at` without an end, `incomplete_expired`, an old row without `ended_at`, cancelled yesterday with
  days left, two active, ended beside an owing one, `paused`, `past_due` without a clock. **The state and the
  stage of all twenty are the same before and after.** Those over already are held until told; the first sweep
  claims one `ending` notice for each of them and for each cancelled to a day.
- **Old servers alive.** Their four-argument call of `billing_clock_save` resolves to the new function; a save
  without `cancel_at` keeps the stored one; unknown notice kinds are left unsent for a new server.
  `billing.ends_pass` starts an hour later.
- **Locks.** Each file is one transaction (`packages/db/src/migrate.ts`). 5990 adds columns to
  `tenant_billing` and `tenant_overrides` and then computes a hold per workspace under that lock: 0.9 s for
  20,000 workspaces. 5991 scans `billing_notices` once for the new check. Additive: only the four-argument
  `billing_clock_save` and the old check are dropped, each replaced in the same transaction.
- **A waiting deletion** meets a day that is never earlier; more than 7 days later it ends `extended`.

### 7. Words

(a) Every sentence leads to something that exists now. Checked each new key of
`packages/i18n/locales/en.json` and `packages/server/src/emails/locales/en.json` against its target:
the billing page, `billing.resume`, `billing.checkout` (refuses only a closed workspace), the payment page.
Two rest on staff's hands, as the spec decided for R4, and exist: "Write to us and we send you your data."
(`page.endedData`, `page.endedDataNoDay`) and "If you want a copy of your data, contact support, and we send it
to you." (`billingMail.ended.action`): staff's `tenants.export`, for a shut workspace too. No sentence names
S06, S04b, S04c, S07 or S08 work.

(b) No sentence promises more than the day the system computes. Every one says "kept until <date> and can be
deleted after that" or "kept and can be deleted later"; none names a number of days to a customer. The staff
text (`kept` of the closed-tenant line) says "at least 90 days ... at least 30 days".

**Sentences that break (a) or (b): none.**

### 8. What the later parts leave open

Safe to be live alone with `lifecycle.auto_delete` off everywhere:

- **A workspace only shut** is never deleted by itself (status `closed` is still required). Its data stays
  until staff act; the texts promise no deletion.
- **Advertising money**: nothing new is charged while shut; what is unfinished is finished and what is due
  goes back, as for a debt today. The return on cancelling is S04c; nothing is lost meanwhile.
- **Staff pages**: staff read `lifecycle.retention` and the RUNBOOK; condition 3.
- **A closed workspace whose subscription Stripe still charges**: as in main today, closing cancels nothing at
  Stripe, and the RUNBOOK now says so. Its `delete_at` moves on with each paid period, so an automatic
  deletion would never come due and never end the subscription: one more reason for condition 2.

## `packages/server/src/billing/events.ts`, every changed line

| Lines (new) | Change | Judgement |
| --- | --- | --- |
| 42-45 | head comment of `invoice.paid` names `notePaid` | right, matches the code |
| 181, 184 | imports `endWhatIsOver`, `paidPeriod` | used below; no cycle that changes load order of a value |
| 240, 306, 1192 | `ENDED`, `isCurrent`, `endMissing` exported | visibility only |
| 278 | comment: the row holds another day as `cancel_at` | right since 5990 |
| 298 | `cancelAt: dateOf(sub.cancel_at)` in `subscriptionFields` | right: every save now names Stripe's own day, null included, so an end taken back at Stripe clears ours |
| 505-507 | comment of `attachPaid` | right: shut from the last paid day, never closed |
| 995-999 | `type Occasion` with `given_up` | right: a voided or written-off invoice is no payment |
| 1003-1011 | comment of `changeClock` | right, and it states the order hold-then-stop and why |
| 1017, 1150 | parameter type `Occasion` | type only |
| 1037-1041 | with a running clock and not `given_up`: `endWhatIsOver`, then `billing_end_hold(tenant, null)` | right. The hold comes before the stop, so a process that dies between does both again; the database decides whether a hold is due (none while a subscription can go on). `continue` when Stripe had something newer re-reads the clock in the next round, bounded by `ROUNDS`. `given_up` gets no 14 days, which is the rule |
| 1044-1047 | `paidOf` as fifth argument of `billing_clock_save` | right: only `paid` names the subscription, so only a paid invoice tells of a payment where no clock runs (D15); old servers pass four |
| 1097-1129 | `notePaid` | right: the period is noted before the clock; a lacking answer is reported by ids alone and thrown only after the clock, so Stripe delivers again; a lacking fact gives no period and takes none |
| 1131-1139 | `namesBuyer` | right: an invoice counts before its workspace exists only when its metadata names a signup of ours that exists, or a tenant |
| 1141-1145 | comment of `invoiceEvent` | right |
| 1159-1170 | no tenant yet and `paid`: note by subscription alone, look again, else settle; with a tenant: note, clock, settle | right: `billing_invoice_paid` with a null tenant writes only while no row of that subscription exists, so a tenant's row is never written past its tenant |
| 1335, 1340 | `invoice.voided`, `invoice.marked_uncollectible`: `given_up` instead of `settled` | right, and the one change of behaviour for existing events: the clock stops as before, without the hold |

## Frozen files changed by the step

- `/tmp/claude-0/s/602441891918/scratchpad/wt-review/docs/contracts/tenancy.md` (in the repository:
  `docs/contracts/tenancy.md`): §3, row of the subscription (`cancel_at` changes only when named), row
  `billing_state` (rule 5), new rows `workspace_end`, `billing_end_hold`, `billing_invoice_paid`,
  `billing_notice_day`, `billing_end_told`, `billing_ends_to_check`, `billing_end_answered`, rows
  `billing_advance` and `billing_notices_claim` extended. Each change has its `CONTRACT` line in
  `docs/DECISIONS.md`; the last one (line 19815) carries sha256 `a29c21ff...3714ec8`, which is the file's hash.
- `/tmp/claude-0/s/602441891918/scratchpad/wt-review/tools/contract-frozen.json` (in the repository:
  `tools/contract-frozen.json`): the hash of `tenancy.md`, the same value.

No file under `packages/*/test/contract/**` changed. `THIRD_PARTY.md` did not change and no copied file was
found in the diff.

## Tests that existed before and were changed

Read each diff for a weakening: `packages/db/test/platform/{billing-fixed-dates,billing-notices,billing-offers,billing-state}.test.ts`,
`packages/server/test/billing/{clock-model,debt-settled,ended-debt,procedures,subscription-end}.test.ts`,
`billing-stage/matrix.test.ts`, `isolation/*`, `procedures/email.test.ts`. Assertions follow the new rule or
were extended; one case was replaced by another of the same weight; `isolation/whole.ts` no longer lists
`platform.tenant_retention` as staff only because the customer's answer now reads its days through
`workspace_end`. None weakened.

## What I ran

- Client unit tests without a database (`--project browser --project browser-isolated`):
  `apps/client/test/{billing-cancel,billing-kept,shell-ending,billing-page}.test.tsx`: 198 passed.
- SQL in `tui26_review`, every scenario inside `begin ... rollback`: the cases named in the answers, the 96
  variants, the twenty release-day kinds, the timing with 20,000 workspaces, the rights of 45 functions.

## What I did not run, and could not judge

- `pnpm verify` and the suites of `packages/db`, `packages/server`, `packages/server-admin`: forbidden until
  the database is free. Condition 1.
- The real Stripe: whether it takes `cancel_at` on an `unpaid` subscription, what it does with the open
  invoice of a subscription ended at once, the order and delay of its events.
- Passing time: my scenarios ran in one transaction, so "14 days later" was planted, not waited for.
- Read only in part: `tools/stripe-mock`, `tools/kpi`, `packages/db/src/{contract,platform-api,schema/platform}.ts`
  (typed wrappers), `packages/api-contract-admin`, the Arabic test locale.
- What a shut workspace's public website shows (D13) is decided in a later step; here it behaves as for a
  debt today.
