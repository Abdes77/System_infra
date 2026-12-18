# TSCHS07b · Calendly webhook route and invitee events

## Outcome

Every Calendly booking and cancellation of a connected tenant arrives as a booking record (`source`
`calendly`) and a hold, in exactly that tenant. Nothing is read or written before the delivery's
signature is proven. Design `docs/design/part-37.md` M2, 5; `autobuild/SPEC.md` Q37.36.

1. `packages/server/src/schedule/calendly-events.ts`.
   - Port the delivery parser of the source's `calendly/webhook.ts` (`CalendlyWebhookBody`, the
     invitee payload; `invitee.created` and `invitee.canceled`, anything else ignored), without
     its signature code.
   - The signature is checked with the existing `verifyWebhookSignature` of
     `packages/server/src/workflows/hook-signature.ts` (header `calendly-webhook-signature`,
     tolerance 180 s).
   - The route opens the signing key with `openCalendlySigningKey(row)` of TSCHS07a, never on
     its own.
   - `applyCalendlyDelivery(tenantId, delivery)` writes through `scheduleRecords(tenantId)`
     (TSCHS04a) only.
   - `invitee.created`:
     - in one change, `writeHold` (TSCHS05) with `refuseOverlap: false`: `source 'calendly'`,
       `external_id` the invitee URI, `command_id` a new id, the booking id made first;
     - then the record with those ids: `status` `confirmed`, the title from the event name, the
       customer name and email from the invitee;
     - a repeat finds the hold by `external_id` and writes nothing, or finishes the record a
       crash left out, with the same ids.
   - `invitee.canceled` sets the record `cancelled` and the hold `cancelled`; an unknown invitee
     changes nothing.
2. `packages/server/src/routes/schedule-hooks.ts` and its line in `routes/index.ts`, on the
   pattern of `routes/inbox-hooks.ts`: `POST /api/schedule/hooks/calendly/:key`, stage `open`.
   - The body is read as exact bytes, at most 1 MiB (`413`).
   - These all answer `401` after the same work, a fixed dummy key being checked when there is no
     real one:
     - a key that is not 43 base64url characters;
     - an unknown key (`schedule_route_find`);
     - a `tenant.schedule_calendly` row whose route key or connection differs;
     - a box that does not open;
     - a bad, missing or stale signature.
   - Then a tenant that is not active, or lacks `schedule.core` or `schedule.calendly`, answers
     `401` and writes nothing.
   - An unreadable body answers `400`; otherwise the delivery is applied and the answer is `204`.
   - Nothing of the body or key is logged or echoed.
3. Tests (`packages/server/test/schedule/`).
   - `calendly-fixtures.ts`, ported from the source's `testing/fixtures.ts`: deliveries and their
     signature header.
   - `calendly-hook.test.ts` covers:
     - `413`;
     - `401` for an unsigned delivery, a wrong key, another tenant's key with this tenant's
       route, a timestamp 181 s old or 181 s ahead, and an unknown route, all alike;
     - `204` with the booking and the hold;
     - the same delivery twice writes once;
     - a Calendly booking over an existing member booking is still recorded;
     - cancel, an ignored event, and a tenant without the feature.
   - It ends with the walking skeleton:
     1. connect, with `calendly-support.ts` of TSCHS07a;
     2. a signed `invitee.created`;
     3. the record is readable through the system store and the span is busy in
        `scheduleSlots`;
     4. booking that span's slot id gives `schedule_slot_unavailable` (`findSlot` refuses
        first);
     5. a slot id taken from `scheduleSlots` before the delivery and booked after it gives
        `schedule_slot_taken`;
     6. a signed `invitee.canceled`;
     7. the slot is free again.
   - Import test helpers only from `calendly-support.ts` and `calendly-fixtures.ts`, never from a
     `.test.ts` file.

Ported files keep a header naming the source and get `THIRD_PARTY.md` rows. Reuse before port
(builder rule 15): anything you drop because main has it gets a line `TSCHS07b: reuse existing
<thing> instead of port` in `docs/DECISIONS.md`.

## Read

- `autobuild/SPEC.md` Q37.36; `docs/design/part-37.md` 5
- `packages/server/src/routes/inbox-hooks.ts` (whole), `routes/index.ts`; `packages/server/src/workflows/hook-signature.ts`
- `packages/server/src/schedule/{records,holds,slots,book,calendly}.ts` (TSCHS04a, TSCHS05, TSCHS07a); `packages/server/test/schedule/calendly-support.ts` (TSCHS07a)
- Source: `packages/scheduling/src/calendly/webhook.ts`, `testing/fixtures.ts`, `server/calendly-hook.ts` lines 80–287 (the state changes)

## Owns

- `packages/server/src/schedule/calendly-events.ts`, `packages/server/src/routes/schedule-hooks.ts` (new), `routes/index.ts` (one line)
- `packages/server/test/schedule/calendly-fixtures.ts`, `calendly-hook.test.ts` (new)
- `THIRD_PARTY.md` (rows), `docs/DECISIONS.md` (lines at the end); measurement output as `pnpm kpi:k1` writes it (`autobuild/kpi.json`, `docs/KPI_LOG.md`)

## Do not change

- Every frozen file; `packages/server/src/workflows/**`; the tests of TSCHS04a–TSCHS07a (`calendly-support.ts` included); migrations; `e2e/**`.

## Interfaces

- Provides `applyCalendlyDelivery` and the route; TSCHS11 attacks them.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/schedule/calendly-hook.test.ts` passes
- `node tools/checks/egress-only.mjs` and `pnpm check:no-crm-code` pass
- `pnpm kpi:k1 --gate` passes (run it in the background)

## Out of scope

- The procedures (TSCHS09); the daily sync (TSCHS08); OAuth apps (TOAU, TSCH2).

## For the reviewer (independent: you did not see the work)

This maps a request from the internet to a tenant and writes records as the system. Check that:

- the tenant id never comes from the request;
- nothing of the tenant is read beyond the route, the Calendly row and the box, and nothing is
  written, before the signature is proven;
- all the `401`s are alike;
- the comparison is constant time over the exact bytes, and the window is 180 s on both sides;
- writes go only through `scheduleRecords` and `writeHold`.

A duplicate of existing code (a second HMAC check, an own HTTP call) is a MUST finding. Do not
read `autobuild/reports/TSCHS07b.md` before you have formed your own findings. Then append one row
to the table of `autobuild/FABLE_OWED.md`, in its format:
`| TSCH | TSCHS07b | independent review of the Calendly webhook route (signature first, route to one tenant) and the events, done on Opus at high; Fable second look owed | autobuild/archive/TSCH/FABLE_OWED.md |`.
