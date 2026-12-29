# Spec of track TS7G: messages of Meta reach the region that serves the company

Part 31, work group S7, North American part. Closes finding TS7B-F2 (`autobuild/FINDINGS.md`), one of
the names in `OPENING_WAITS_FOR` (`tools/regions/set.mjs`): North America is not opened before it. Step
ids `TS7GS01` to `TS7GS07`. One additive platform migration (its number by the planner), no online step, no new feature key. Branch
`claude/final-build-ts7g`.

Words: *envelope*, *control plane* and *regional deployment* as in `docs/design/part-31.md`. A
*unit* is the smallest piece of a webhook body that names one account, as `metaUnits` cuts it today: for
WhatsApp one change (by its `phone_number_id`, account-level changes by the entry's business account), for
Messenger and Instagram one entry. **One entry of WhatsApp can hold numbers of companies in different
regions**, so nothing is grouped or sent by entry.

## Where the track starts

Meta has one webhook address per app, so every WhatsApp, Messenger and Instagram event reaches the
EU's deployment (`POST /api/inbox/hooks/meta`, `packages/server/src/routes/inbox-hooks.ts`). It proves
Meta's signature over the exact body, looks each entry's account up on its own, and drops an entry
whose tenant another region serves (`region.misrouted`): that company gets no message.

Needs TS7E: `REGION_ENDPOINTS`, `CONTROL_PLANE_SIGNING_KEY`, `CONTROL_PLANE_PUBLIC_KEYS`, the receiver
route `POST /api/internal/region/apply` as the example. Through it TS7B and TS7D (`@erp/regions`). The
planner compares every name here with the code as merged; where a detail differs, the code wins.

## Requirements

- **Q31.90 The queue.** After Meta's signature is proven, the control plane's deployment handles the units
  it serves as today. A unit of a tenant that another region serves is written, sealed (the box the
  platform uses for secrets, a key of its own), to the platform table `region_relay` (region, id, tenant,
  account, sealed unit with its `object`, tries, next try, created), and Meta gets `200` when that and the own units are
  done. So Meta's answer does not wait for a region, and a region that is down for hours cannot make Meta
  switch off the one webhook every company in Europe depends on. A write that fails is `503`. The table
  belongs to no client role; access only by functions, as the other platform tables of part 31.
  Deleting a tenant removes its waiting units.
- **Q31.91 The relay.** A sender in the cron's list of the control plane, and at once after the write (as
  `regionSyncNow`), sends the units of a region in signed envelopes (kind `inbox.meta`) to
  `POST /api/internal/region/inbox` of that region. **A unit goes to the region of its own tenant and to
  no other**; the region is looked up again at every try, so a company that moved meanwhile is found. **When the region is now the control plane's own**, the
  unit is handled in place by the same function (there is no receiver there); when the account's route is gone at this
  look-up, the unit is removed. **The units of one account go in the order they were written**, also in place: one
  that waits holds back the later ones of its account and of no other (a Messenger `unblock` handled before its older
  `block` would leave the channel in `error`; a person's reply handled before the customer's first message would not
  hold the AI). Both cases are tests. Each
  try has an envelope id of its own. An envelope stays under the size limit of `@erp/regions` with all its
  wrapping; a single unit that does not fit is cut between its messages and statuses, and one message that
  still does not fit is sent with the larger limit this track adds to `sendEnvelope` and the receiver.
- **Q31.92 The receiver.** The route exists only in a regional deployment (`404` elsewhere), verifies the
  envelope with `expectTo = appRegion()`, and hands the units to the same function that handles them today
  (taken out of the route; nothing written twice). It looks every account up again itself and trusts no
  tenant id of the message. It answers for each unit: `done`, `not_served` or `again`. Only `done` removes a
  unit from the queue; `not_served` (the tenant's database is another region's, or the region's copy does not
  know the tenant or the account yet) and `again` (a failure) stay and are tried later. What is dropped in the EU
  today for a reason that is not the region (a paused or disabled channel, a missing feature) is `done`. It never sends a unit on. The id of an envelope is recorded only after its units are
  handled: a receiver killed half-way gets them again, and the provider ids keep a message from being staged
  twice.
- **Q31.97 Nothing lost without a word.** Tries with back-off up to one hour apart; a unit no region takes
  within 7 days is removed, counted, and named to staff by an alert with region and number, never with text.
  The queue's age and length are on the staff page of the regions. The numbers (first try at once, limit of
  a try 10 s for a region that starts cold) are measured and written into the report.
- **Q31.93 The other direction.** What the channel sends (messages, media reads) already leaves from the
  region that serves the tenant; a test proves it. Media of a relayed message is fetched by the region
  that serves the tenant, never by the EU.
- **Q31.94 Seen by staff.** Log `region.relay_failed {region, entries, code}` without account, tenant
  name or text; an alert rule when a region refused or did not answer for 5 minutes.
- **Q31.99 Late signals.** A signal that arrives after days must not undo a newer state: `connection_revoked`
  gets the check of its time that the others have (`markConnectionRevoked` passes no `notBefore` today), so that a
  channel connected again meanwhile stays as it is.
- **Q31.98 Meta's values in the region.** The region's project needs `META_APP_ID` (without it an echo of our own
  answer counts as an answer by a person and stops the AI) and `META_APP_SECRET` where sending uses it. A
  region that takes units without them refuses with `again` and says so in its readiness; a test proves the
  echo case.
- **Q31.95 The opening list.** `TS7B-F2` leaves `OPENING_WAITS_FOR`; the finding is closed with the
  tests' names. `docs/RUNBOOK.md` ("Open the North American region"), `docs/ARCHITECTURE.md`,
  `docs/THREAT_MODEL.md`, `.env.example` and `docs/HUMAN_TODO.md` get added lines.
- **Q31.96 Other providers.** The same question for every address one provider account shares between
  regions (Stripe of part 45, Resend events, Calendly): a table in the step report says for each which
  region gets the event and what happens there. A gap found is a new finding, not built here.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KRG12 relay | 1,000 bodies, among them WhatsApp entries that hold numbers of both regions; the region fails 20 % of the time, is away for 24 hours of the test's clock, and is killed 5 times between staging and answer; 20 companies move meanwhile, in both directions: 0 lost, 0 twice, 0 units in a region that does not serve their tenant, 0 units left | `pnpm test packages/server/test/regions/meta-relay.test.ts` on the target `regions` |
| KINB4 (webhook answer) | not worse than at the start, also while a region is away | its own command |
| K1 isolation | 0 leaks | `pnpm kpi:k1 --gate` |

## What changes for people using the app

A company in North America receives its WhatsApp, Messenger and Instagram messages like one in Europe.

## Out of scope

A second Meta app for North America. It would need its own review by Meta; the relay works with the one
app there is. If Meta or the law asks for one later, the region's own address already works.

## Decisions taken by default

- A relay in our own code instead of a second app at Meta (the owner can change it): no second review by
  Meta, one app to look after. The price: the message of a North American company passes through the European
  deployment, as Meta delivers it there today, and lies there sealed until the region has taken it, normally
  seconds, at most 7 days. It is not logged.
- A queue instead of making Meta deliver again: how long Meta repeats a refused delivery, and when it
  switches a failing webhook off, is Meta's to decide (step 1 reads its documents and writes down what they
  say); the companies in Europe must not depend on another region's health.
- The relayed units travel in our signed envelope, not with Meta's signature: that covers the whole body, and
  the whole body may hold another region's messages.

## Step outline

"Review" is by an agent that did not see the work. Tier and effort are suggestions.

| Step | Title | Build | Review | Covers |
| --- | --- | --- | --- | --- |
| TS7GS01 | What Meta's documents say about repeats and switching off; the units' own function, out of the route, no change of behaviour | opus, medium | opus, medium | Q31.92 |
| TS7GS02 | The queue: migration, functions, sealing, the webhook's answer | opus, high | opus, high | Q31.90 |
| TS7GS03 | The receiver of a region, its answer per unit, Meta's values | opus, high | opus, high | Q31.92, Q31.98 |
| TS7GS04 | The sender: look-up at every try, envelopes and sizes, back-off, the end after 7 days | opus, high | opus, high | Q31.91, Q31.97, Q31.99 |
| TS7GS05 | Media, logs, the alert, the staff page, the table of the other providers | opus, medium | opus, medium | Q31.93, Q31.94, Q31.96, Q31.97 |
| TS7GS06 | Harden: mixed bodies, forged and repeated envelopes, a dead region, a moving company; the security review of the track (tenant isolation) | opus, high | fable, high | KRG12, K1 |
| TS7GS07 | Acceptance, documents, the opening list | opus, medium | none | Q31.95 |
