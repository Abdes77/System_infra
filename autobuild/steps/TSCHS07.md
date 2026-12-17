# TSCHS07 · Calendly connect, the webhook route and invitee events

## Outcome

A tenant connects its Calendly account once; from then on every Calendly booking and
cancellation arrives as a booking record (`source` `calendly`) and a hold, in exactly that tenant,
and nothing is read or written before the delivery's signature is proven. Design
`docs/design/part-37.md` M2, 5; `autobuild/SPEC.md` Q37.36; the routing and key decisions are in
`docs/DECISIONS.md` (lines "TSCH (plan): Calendly deliveries reach…", "…the gate fills
placeholders only…").

1. `packages/server/src/schedule/calendly.ts`:
   - `connectCalendly(db, actor, { connectionId, features })`: the connection must be this
     tenant's, of connector `calendly`, and the tenant must have `schedule.calendly`; a tenant
     already connected gets `CONFLICT` `schedule_calendly_connected`. Order: make the route key
     (32 random bytes, base64url); claim it with `platformApi().schedule_route_claim(tenantId,
     'calendly', key, connectionId)` **before** any call; `callConnector` `current_user` (source
     `schedule`); make the signing key (32 random bytes) and seal it with `sealSecrets` of
     `connectors/secret-box.ts` for an owner tag of its own (as `channelBoxOwner` of
     `inbox/channels/secrets.ts` does: tag, tenant's settings row, connection id, route key);
     `webhook_subscribe` with the callback URL
     `https://<subdomain>.<tenantDomain()>/api/schedule/hooks/calendly/<key>` (subdomain from
     `platformApi().email_tenant_info`, as `hooksBase` of `procedures/workflow-hooks.ts`), the
     signing key as input and in `clean`; then one `commitChange` (audit
     `schedule.calendly.connect`, no key, URI or token in it) writing the columns of
     `tenant.schedule_settings`. Any failure after the claim releases the route; a failure of the
     final write also deletes the subscription.
   - `disconnectCalendly(db, actor)`: `webhook_delete` (a `404` is fine), release the route,
     clear the columns (audit `schedule.calendly.disconnect`).
2. `packages/server/src/schedule/calendly-events.ts`: the delivery parser ported from the
   source's `calendly/webhook.ts` (`CalendlyWebhookBody`, the invitee payload, `invitee.created`
   and `invitee.canceled`, anything else ignored) **without** its signature code: the signature
   is checked with the existing `verifyWebhookSignature` of
   `packages/server/src/workflows/hook-signature.ts` (header `calendly-webhook-signature`,
   tolerance 180 s). `applyCalendlyDelivery(tenantId, delivery)` writes through
   `scheduleRecords(tenantId)` (TSCHS04) only: `invitee.created` inserts the hold first
   (`source 'calendly'`, `external_id` the invitee URI, `command_id` a new id, booking id made
   first) and creates the record with those ids (`status` `confirmed`, title from the event
   name, customer name and email from the invitee); a repeat finds the hold by `external_id` and
   writes nothing (or finishes the record a crash left out, with the same ids). `invitee.canceled`
   sets the record `cancelled` and the hold `cancelled`; an unknown invitee changes nothing.
3. `packages/server/src/routes/schedule-hooks.ts` and its line in `routes/index.ts`, on the
   pattern of `routes/inbox-hooks.ts`: `POST /api/schedule/hooks/calendly/:key`, stage `open`,
   body at most 1 MiB read as exact bytes (`413`); a key that is not 43 base64url characters, an
   unknown key, a settings row whose route key or connection differs, a box that does not open
   and a bad, missing or stale signature all answer `401` after the same work (a fixed dummy key
   is checked when there is no real one); then a tenant that is not active or lacks
   `schedule.core` or `schedule.calendly` answers `401` and writes nothing; an unreadable body
   `400`; otherwise the delivery is applied and the answer is `204`. Nothing of the body or key
   is logged or echoed.
4. Tests (`packages/server/test/schedule/`): `calendly-fixtures.ts` ported from the source's
   `testing/fixtures.ts` (deliveries and their signature header); `calendly-connect.test.ts`
   against the gate's fakes (claim before the call, the callback URL and the signing key in the
   subscribe body, release on each failure, nothing secret in the answer, audit or call record,
   the second connect refused, disconnect); `calendly-hook.test.ts` (413; 401 for unsigned,
   wrong key, another tenant's key with this tenant's route, a timestamp 181 s old, an unknown
   route; the 401s identical; 204 with the booking and hold; the same delivery twice writes once;
   cancel; an ignored event; a tenant without the feature), ending with the walking skeleton:
   connect → signed `invitee.created` → the record through the system store and in
   `scheduleSlots` as busy → signed `invitee.canceled` → the slot free again.

Ported files keep a header naming the source and get `THIRD_PARTY.md` rows. Reuse before port
(builder rule 15): each dropped piece gets a line `TSCHS07: reuse existing <thing> instead of
port` in `docs/DECISIONS.md`.

## Read

- `autobuild/SPEC.md` Q37.36; `docs/design/part-37.md` 5
- `packages/server/src/routes/inbox-hooks.ts` (whole), `routes/index.ts`; `packages/server/src/workflows/hook-signature.ts`
- `packages/server/src/procedures/workflow-hooks.ts` lines 1–30; `packages/server/src/inbox/channels/secrets.ts`
- `packages/server/src/schedule/{records,book,slots}.ts` (TSCHS04, TSCHS05); `connectors/types/calendly.ts`, `call.ts` `ConnectorCallInput` (TSCHS06)
- Source: `packages/scheduling/src/calendly/webhook.ts`, `testing/fixtures.ts`, `server/calendly-hook.ts` lines 80–287 (the state changes)

## Owns

- `packages/server/src/schedule/calendly.ts`, `calendly-events.ts`, `packages/server/src/routes/schedule-hooks.ts` (new), `routes/index.ts` (one line)
- `packages/server/test/schedule/calendly-fixtures.ts`, `calendly-connect.test.ts`, `calendly-hook.test.ts` (new)
- `THIRD_PARTY.md` (rows), `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file; the tests of TSCHS04–TSCHS06; `packages/server/src/workflows/**`; migrations; `e2e/**`.

## Interfaces

- Provides `connectCalendly`, `disconnectCalendly` (TSCHS09), `applyCalendlyDelivery` and the
  stored subscription (TSCHS08's sync).

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/schedule/calendly-hook.test.ts packages/server/test/schedule/calendly-connect.test.ts` passes
- `node tools/checks/egress-only.mjs` and `pnpm check:no-crm-code` pass
- `pnpm kpi:k1 --gate` passes (run it in the background)

## Out of scope

- The procedures (TSCHS09); the daily sync (TSCHS08); OAuth apps (TOAU, TSCH2).

## For the reviewer (independent: you did not see the work)

This maps a request from the internet to a tenant and writes records as the system. Check: the
tenant id never comes from the request; nothing is written and nothing of the tenant read beyond
the route, the settings row and the box before the signature is proven; all `401`s are alike;
the comparison is constant time over the exact bytes and the window is 180 s on both sides; the
route is claimed before the subscription and released on every failure; the signing key never
reaches an answer, a log, an audit row, an event or a call record; writes go only through
`scheduleRecords`. A duplicate of existing code (a second HMAC check, an own HTTP call) is a MUST
finding. Do not read `autobuild/reports/TSCHS07.md` before you have formed your own findings. Then
append one row to the table of `autobuild/FABLE_OWED.md`, in its format:
`| TSCH | TSCHS07 | independent review of the Calendly route (signature first, route to one tenant) and the connect flow, done on Opus at high; Fable second look owed | autobuild/archive/TSCH/FABLE_OWED.md |`.
