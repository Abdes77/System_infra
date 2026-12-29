# Spec of track TS7G: messages of Meta reach the region that serves the company

Part 31, work group S7, North American part. Closes finding TS7B-F2 (`autobuild/FINDINGS.md`), one of
the names in `OPENING_WAITS_FOR` (`tools/regions/set.mjs`): North America is not opened before it. Step
ids `TS7GS01` to `TS7GS06`. No migration, no online step, no new feature key. Branch
`claude/final-build-ts7g`.

Words: *envelope*, *control plane* and *regional deployment* as in `docs/design/part-31.md`. An
*entry* is one element of `entry[]` in a webhook body of Meta; it names one account.

## Where the track starts

Meta has one webhook address per app, so every WhatsApp, Messenger and Instagram event reaches the
EU's deployment (`POST /api/inbox/hooks/meta`, `packages/server/src/routes/inbox-hooks.ts`). It proves
Meta's signature over the exact body, looks each entry's account up on its own, and drops an entry
whose tenant another region serves (`region.misrouted`): that company gets no message.

Needs TS7E: `REGION_ENDPOINTS`, `CONTROL_PLANE_SIGNING_KEY`, `CONTROL_PLANE_PUBLIC_KEYS`, the receiver
route `POST /api/internal/region/apply` as the example. Through it TS7B and TS7D (`@erp/regions`). The
planner compares every name here with the code as merged; where a detail differs, the code wins.

## Requirements

- **Q31.90 The relay.** After Meta's signature is proven, the control plane's deployment groups the
  entries of tenants that another region serves by region, and sends each group as one signed envelope
  (kind `inbox.meta`: the body's `object` and only these entries, unchanged) to
  `POST /api/internal/region/inbox` of that region. **An entry goes to the region of its own tenant and
  to no other**: the whole body is never passed on, because one body can hold entries of companies of
  both regions. A body too large for one envelope is sent in several, cut between entries.
- **Q31.91 The receiver.** The route exists only in a regional deployment (`404` elsewhere), verifies
  the envelope with `expectTo = appRegion()`, refuses one seen before as done, and hands the entries to
  the same code that handles them today (one function, taken out of the route; nothing written twice).
  It looks every account up again itself and trusts no tenant id of the message. An entry it does not
  serve is dropped with the same log line and never sent on: a relay has one hop.
- **Q31.92 Nothing lost, nothing twice.** Meta gets `200` only when every group was accepted and the own
  entries are done; otherwise `503` with `retry-after`, so that Meta delivers the body again. A repeat
  stages nothing twice (provider ids), in either region. The time for all regions together is bounded
  (2 s each, side by side), and a region that does not answer does not hold back the EU's own entries.
- **Q31.93 The other direction.** What the channel sends (messages, media reads) already leaves from the
  region that serves the tenant; a test proves it. Media of a relayed message is fetched by the region
  that serves the tenant, never by the EU.
- **Q31.94 Seen by staff.** Log `region.relay_failed {region, entries, code}` without account, tenant
  name or text; an alert rule when a region refused or did not answer for 5 minutes.
- **Q31.95 The opening list.** `TS7B-F2` leaves `OPENING_WAITS_FOR`; the finding is closed with the
  tests' names. `docs/RUNBOOK.md` ("Open the North American region"), `docs/ARCHITECTURE.md`,
  `docs/THREAT_MODEL.md`, `.env.example` and `docs/HUMAN_TODO.md` get added lines.
- **Q31.96 Other providers.** The same question for every address one provider account shares between
  regions (Stripe of part 45, Resend events, Calendly): a table in the step report says for each which
  region gets the event and what happens there. A gap found is a new finding, not built here.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KRG12 relay | 1,000 bodies with mixed entries, the region failing 20 % of the time and killed 5 times: 0 lost, 0 twice, 0 entries in a region that does not serve their tenant | `pnpm test packages/server/test/regions/meta-relay.test.ts` on the target `regions` |
| KINB4 (webhook answer) | not worse than at the start for a body without foreign entries | its own command |
| K1 isolation | 0 leaks | `pnpm kpi:k1 --gate` |

## What changes for people using the app

A company in North America receives its WhatsApp, Messenger and Instagram messages like one in Europe.

## Out of scope

A second Meta app for North America. It would need its own review by Meta; the relay works with the one
app there is. If Meta or the law asks for one later, the region's own address already works.

## Decisions taken by default

- A relay in our own code instead of a second app at Meta (the owner can change it): no second review by
  Meta, one app to look after. The price: the text of a message to a North American company passes
  through the European deployment, as Meta delivers it there today; it is not stored there and not logged.
- The relayed entries travel in our signed envelope, not with Meta's signature: that covers the whole
  body, and the whole body may hold another region's messages.

## Step outline

"Review" is by an agent that did not see the work. Tier and effort are suggestions.

| Step | Title | Build | Review | Covers |
| --- | --- | --- | --- | --- |
| TS7GS01 | The entries' own function, out of the route, no change of behaviour | opus, medium | opus, medium | Q31.91 |
| TS7GS02 | The receiver of a region | opus, high | opus, high | Q31.91 |
| TS7GS03 | The relay: groups, envelopes, answers, time limits | opus, high | opus, high | Q31.90, Q31.92 |
| TS7GS04 | Media, logs, the alert, the table of the other providers | opus, medium | opus, medium | Q31.93, Q31.94, Q31.96 |
| TS7GS05 | Harden: mixed bodies, forged and repeated envelopes, a dead region; the security review of the track (tenant isolation) | opus, high | fable, high | KRG12, K1 |
| TS7GS06 | Acceptance, documents, the opening list | opus, medium | none | Q31.95 |
