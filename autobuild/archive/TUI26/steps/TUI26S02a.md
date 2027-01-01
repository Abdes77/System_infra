# TUI26S02a · What Stripe says of an end

Depends on: TUI26S01b. The spec is `autobuild/SPEC.md`; its decisions D1 to D12 are not reopened here. Protect the paying customer first: a wrong shut is worse than a day of free access.

## Outcome

What Stripe says of an end reaches our row in every form, an end whose event was lost is asked for, and a late payment opens the workspace for its 14 days, in whichever order the events come. Nobody is shut because we did not hear something, and a silent Stripe holds up no notice.

## Gate note

- **The gate** runs this step's checks from `autobuild/plan.json`: its own test files, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Run each yourself before you report. **Never `pnpm verify` here**: over 5,000 s.
- **The whole run** is GitHub's, on the pushed head at the end of the group S02a, S02b, S03. The track session does all of it (`autobuild/archive/TUI26/handoff/WHOLE_RUNS.md`); you do not push, wait or write its line. A gate that says "no line" is the track session's to answer.
- **Tests:** `pnpm test <file> <file>`, never a vitest project by name (`--project node` alone leaves out more than half of the server tests). Nothing in the foreground over ten minutes: `kpi:*` and slow suites detached, output in `.tmp/`, and you read its end.
- **At the same time on 4 CPUs:** typecheck and lint may run beside one database test. One at a time, because they share the local database, fixed ports or the browser: tests of `packages/db`, `packages/server`, `packages/server-admin`, every `kpi:*`, `pnpm test:e2e`, `test:a11y`. `--only check` beside none of these.
- **Rules:** git only to read; never `autobuild/ab.mjs`, no `playwright install`, no other agent; stop every server you start. No test, check or limit weakened, skipped or retried. An older test changes only where it asserts what this brief changes: one line at the end of `docs/DECISIONS.md` (`- TUI26S02a: ...`): the file, what it said, what it says. The repository is public: no secret, no real address, no recipe for an attack.
- **Report** `autobuild/reports/TUI26S02a.md`: line 1 `STATUS: DONE` or `STATUS: BLOCKED`; a line `Verify: whole run of the group owed`; a line `Deploy: ...` (`none`, or what the release does); each changed line of `packages/server/src/billing/events.ts` with its reason, or `events.ts: untouched`; last `## Closing block`, one line each: `Decisions`, `Fields and names for later steps`, `Changed older tests`, `Plan changes needed`, `For the chain session` (`none` where there is nothing). Later steps read only that block.
- **The reviewer** did not see the work, reads the spec's decisions first, tries to shut a customer who pays, and names every changed frozen file by its full path.

## Read

- autobuild/SPEC.md D2, D5, D6, D9; the closing blocks of the reports of S01a and S01b
- packages/server/src/billing/events.ts: 86-135, 250-370, 461-600, 915-1080, 1115-1250 (`nothingOwed`, `changeClock`, its three callers, `subscriptionChanged`), and `keepSubscription`, `tokenOf`; store.ts:85-235; stripe.ts:379-420 (`EVENT_READ`, `readSubscription`); advance-job.ts; grace.ts
- packages/server/src/routes/cron.ts:30-60, 115-165 (20 s in all)
- packages/server/test/billing/{advance-notices,events-order,ended-debt}.test.ts and advance-support.ts

## Owns

- packages/server/src/billing/{events,store,stripe,advance-job}.ts, and a file beside them for the asking; tools/stripe-mock/** additively
- packages/server/test/billing/{ended-sweep,ended-paid-late}.test.ts (new), older tests beside them where this brief changes what they assert; docs/DECISIONS.md, new lines at its end

## Do not change

- events.ts beyond D9: the field `cancelAt` in `subscriptionFields`, the comments at 260-266 and 488, in `changeClock` the occasion it is told, the row brought up to date and the one call of `billing_end_hold`, and an `export` the asking needs. Each line stands in the report. No second way to save a subscription; no change of when the clock starts or stops, of the tokens, the order of events or `attachPaid`.
- Migrations. A proven fault of the SQL of S01a or S01b: `STATUS: BLOCKED` with the failing case; the track session makes a repair step (new number, own review). The mails (S02b).

## Interfaces

- `SubscriptionFields.cancelAt` (Stripe's `cancel_at`) is written with every save; `cancelAtPeriodEnd` keeps its meaning. `subscriptionEndsAt` answers `ends_at` of `workspace_end` and computes nothing.
- One function asks about one subscription, for the sweep and for `changeClock`: the token, then Stripe, then compare with our row; nothing new: only `billing_end_answered`, no save, no `noteBillingChange()`, `tenants.plan_key` untouched; new: `billing_end_hold(tenant, end)` if our row held no end and Stripe names one, then `keepSubscription`, then `billing_end_answered`.
- In `changeClock`, for every occasion but `invoice.voided` and `invoice.marked_uncollectible`, with a running clock and nothing owed: rows of ours that are current and over at Stripe are brought up to date by that function; then `billing_end_hold(tenantId, null)`, then `billing_clock_save` as today. A refused save repeats all of it.
- In `runBillingAdvance`, after `billing_advance` AND the notices: at most 20 single questions (`billing_ends_to_check`), 5 s each without a retry, none begun when fewer than 8 s are left; the first without an answer ends the asking of this run. Another failure of one row never stops the next. When something ended: one more `billing_advance`. With `report`: `reportError`, ids only.
- After them, while the cursor `billing.ends_pass` exists and is neither `done` nor `from:` a time to come: one page of 100 of Stripe's list of subscriptions that are not over. A row of ours is asked about only where Stripe's `cancel_at` is an end our row holds in neither form. The cursor is the last id that was dealt with; an id Stripe no longer knows starts the pass anew; the last page writes `done`. Questions of the pass count into the 20.
- tools/stripe-mock: `cancel_at_period_end` and `cancel_at` on `POST /v1/subscriptions/:id`, with Stripe's `canceled_at` and `customer.subscription.updated`; the list by `limit` and `starting_after`; `POST /mock/subscriptions/:id/period-end`: a subscription set to end is ended now as Stripe does it, and the end of its period (and `cancel_at`) moves to this moment; another one is refused. Compare with docs.stripe.com; name the page and the day in the comment.

## Done when

- every check of the step passes; `events-order.test.ts`, `events-again.test.ts` unchanged
- `clock-model.test.ts`: ONLY its hand-made platform (`World.deps()`) gets the three functions `changeClock` now calls (`billing_current_subscriptions` from the model's own rows, `billing_end_hold`, `billing_end_answered`), as the report of the first attempt shows; its table, lives, seeds and every assertion stay word for word. The reviewer judges exactly this change; one line in docs/DECISIONS.md
- `ended-sweep.test.ts`: the event of the end is lost and Stripe says canceled: shut from the stored day, not from today; Stripe says active with a new period: open, row corrected; no answer: open, asked again, reported once a day; the event arrives while the sweep reads: the newer state stays; no stored end and the period over by 2 days: not asked, by 4: asked; two runs at once; a second paid subscription keeps the workspace open
- the same file: 300 rows to check with a Stripe that hangs: the due notices still go out, and the run ends within its budget; an answer with nothing new: no save, the cache kept, a plan that staff set stays
- the same file, the pass: 250 subscriptions in three pages, over runs that stop in between; only the rows that lacked their end are touched, each with its 14 days; `done` stays done; an end that comes by event before the pass reached the row: 14 days
- `cancel_at` to another day is kept, moved, taken back; an event without it changes nothing else in the row
- `ended-paid-late.test.ts`, by events: paid 100 days after the end: open 14 days, then shut; `payment_failed` handled after the payment, `subscription.deleted` handled after the payment, each followed by `invoice.paid`: 14 days both times; `invoice.paid` handled before the event of the end: 14 days too; delivered twice; two open invoices, the last one opens
- the same file: voided, written off, forgiven by staff, paid with another still owed: no hold; the process dies between hold and clock: the repeat gives the same end
- after the stand-in's `period-end` and its event the state is `shut` at once

## Out of scope

- The mails (S02b), procedures for the customer (S03), pages.
