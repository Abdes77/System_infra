# TAB2S05d · The daily reading from Stripe, and the end of the person's id

## Outcome

Once a day the staff worker reads from Stripe what happened in the last days and stores what the webhook missed, so revenue is complete whatever was lost. What cannot be stored yet is kept in mind and tried again until it can. 400 days after a payment the person's id is taken off its rows.

This step needs nothing of the tracks TAB1 and TAB7. TAB1 adds a fleet part of its own (`experiments`) to the same two lists: keep your lines few.

## Read

- autobuild/steps/TAB2-common.md, autobuild/steps/TAB2-money.md
- packages/server/src/billing/revenue.ts (made by TAB2S05c); packages/server/src/billing/stripe.ts lines 1 to 60 (`usesStripeMock`, a hosted process without a key)
- packages/server-admin/src/fleet/tick.ts lines 1 to 260 (`FleetPart`, `creditsPart`: once a day with a `resume` across ticks and a lease), src/fleet/cursors.ts (`updateCursor`, `takeLease`)
- tools/perf/fleet-tick-run.ts lines 100 to 130

## Owns

- packages/server-admin/src/revenue/{daily,index}.ts, packages/server-admin/test/revenue/daily.test.ts (new)
- added lines: `'revenue'` in `FleetPartName` and `revenuePart()` in `defaultFleetParts()` directly after `creditsPart()` (packages/server-admin/src/fleet/tick.ts); existing tests that list the fleet parts (the added name only)

## Interfaces

```ts
export function revenuePart(deps?: { stripe?: StripeClient; platform?: PlatformApi } & CursorDbOption): FleetPart;
```

- **The reading** goes over `events.list({ types: REVENUE_EVENTS, created: { gte, lte: now } })`, newest first, and gives each event to `revenueOfEvent`: Stripe keeps events 30 days, also those no webhook received, and only the event tells of an invoice made long ago and paid yesterday, or of a dispute won after months; a list of invoices of the last 3 days would miss both.
- **Where a pass begins**: at the earliest of three moments: 3 days before now; the moment the last finished pass began, less one hour; the time of the oldest event that is still open (next point). Never more than 30 days back. **When no pass ever finished, 30 days back.** So days without a worker, and the first deployment, are made good.
- **Open events.** An event that failed, or answered `unknown_company` (a workspace whose set-up staff repair later) or `not_final` (a refund under way), is open. The cursor keeps the time of the oldest one, and the next pass begins there. An event that is still open when it is 30 days old is reported once (`throttledReport`, its type and code, no id of a customer) and given up; `detail` counts open and given-up events.
- An invoice that has rows already is skipped before Stripe is asked (one query for the ids of a page of the list). Refunds and disputes are few and are read again.
- One pass a day. The cursor `<prefix>.revenue` holds the day, where the pass began, the last event done, the oldest open one and the lease, as `creditsPart` does; two processes never run one pass at once. **The unit of work is one event**, not a page: it may take 5 seconds at Stripe, so none starts with less than 5 seconds and the tick's margin left, and the cursor moves after each. A tick that ends, or a process that is killed, costs at most one event, done again without harm.
- **Without Stripe nothing happens**: with neither `STRIPE_SECRET_KEY` nor `STRIPE_MOCK_URL` set, or in a hosted process without a key, the part answers `{ ran: false, units: 0, detail: { skipped: 'no_stripe' } }`, claims nothing and reports nothing. So no existing test and no measurement of the fleet tick begins to call the stand-in.
- **At the end of a pass**: `update platform.revenue_entries set user_id = null where user_id is not null and paid_at < now - 400 days`, at most 5,000 rows a slice while the budget lasts. `signed_up_at` stays.

## Done when

- `node autobuild/steps/tab2-checks.mjs named 'the daily reading makes good what the webhook missed|the first pass reads 30 days|an invoice paid long after it was made|the first invoice of a new company|a company set up on day 5|a refund pending for ten days|days without a worker|two processes read one pass|one event at a time|no Stripe, no claim|the person is taken off after 400 days' packages/server-admin/test/revenue/daily.test.ts` passes; more cases: a budget that ends after three events and the tick that goes on; a kill between two events; an event that fails for 30 days, reported once; 45 days without a worker (30 are read, and `detail` says `gap`); 250 events over three pages of the list
- `pnpm test packages/server-admin/test/fleet packages/server/test/isolation/fleet.test.ts` passes
- the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- The command and the deletion of a company (TAB2S05e), a report of revenue for staff. No review follows this step: the money review of TAB2S10b covers it.
