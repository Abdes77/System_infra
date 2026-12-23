STATUS: DONE

# TSCHS07b · Calendly webhook route and invitee events to bookings

## Done when

- `pnpm verify` exits 0. I ran it in the background with its output in a log. The tail of the log:
  `Test Files  901 passed | 18 skipped (919)`, `Tests  32616 passed | 31 skipped (32647)`, `exit=0`.
- `pnpm test packages/server/test/schedule/calendly-hook.test.ts` passes: `Tests  12 passed (12)`.
  The test also ran inside `pnpm verify`.
- `node tools/checks/egress-only.mjs` printed `egress-only ok: 1960 files read, 645 server files checked for outward calls, 10 allowed in tools/checks/egress-allow.json`.
  `pnpm check:no-crm-code` printed `no-crm-code ok: 964 files`.
- `pnpm kpi:k1 --gate` (run in the background) printed `K1: 0 leaks (1530 cases, 0 failed; tenant tables covered 68 of 68; tenant procedures covered 131 of 131; tenant jobs covered 32 of 32)` and exited 0.

## What was built

- `packages/server/src/schedule/calendly-events.ts`:
  - The delivery parser is ported from the source: `CalendlyWebhookBody`, the invitee payload and `parseCalendlyDelivery`. `invitee.created` and `invitee.canceled` are handled; any other event comes back as `ignored`. The source's signature code is left out.
  - `checkCalendlySignature` calls the existing `verifyWebhookSignature` with a tolerance of 180 s. The header is `calendly-webhook-signature`.
  - `applyCalendlyDelivery(tenantId, delivery)` writes records only through `scheduleRecords(tenantId)` and holds only through `writeHold`. It cancels through `cancelBooking` of `book.ts`, and through `setHoldState` for a hold that has no record.
  - On `invitee.created`, one change writes the hold with `writeHold` (`refuseOverlap: false`, `dayLimit: false`). The hold has state `confirmed`, source `calendly`, `external_id` set to the invitee URI, and a booking id and command id made first. The record is then created with those ids. A repeat finds the hold by `external_id` and either writes nothing or writes the missing record with the same ids. When two copies of a delivery arrive at once, the unique index on `external_id` makes the later copy run as a repeat.
  - On `invitee.canceled`, the record and the hold are set to `cancelled`. An unknown invitee changes nothing.
- `packages/server/src/routes/schedule-hooks.ts`, plus one line in `routes/index.ts`: `POST /api/schedule/hooks/calendly/:key`, stage `open`.
  - The body is read as exact bytes, at most 1 MiB; a larger body gets `413`.
  - Only a key of 43 base64url characters is looked up with `schedule_route_find`. Then the route reads the `tenant.schedule_calendly` row, which must hold the same route key and connection, and opens the signing key with `openCalendlySigningKey(row)`.
  - The signature is always checked, with a fixed dummy key when there is no real one. Every failure gives the same `401`.
  - A tenant that is not active, or lacks `schedule.core` or `schedule.calendly`, also gets `401`.
  - Otherwise the answer is `400` for a body that cannot be read, or `204` once the delivery is applied.
  - The route logs nothing from the body. An error message is logged only scrubbed, with the key replaced.
- Tests (`packages/server/test/schedule/`):
  - `calendly-fixtures.ts` is ported from `testing/fixtures.ts`.
  - `calendly-hook.test.ts` covers:
    - `413`.
    - The same `401` for: no signature; a wrong key; tenant B's key on A's route; a timestamp 181 s old or 181 s ahead; a changed body; an unknown key, a malformed key and a key that is too long; a body that is not UTF-8; another host.
    - The 180 s window: 180 s is accepted and 181 s refused, on both sides.
    - A link row whose route key or connection differs, or whose box does not open: the same `401`, nothing written.
    - `204` with the booking and the hold.
    - The same delivery sent twice, and three times at once, writes once.
    - A hold whose record is missing is finished with the same ids.
    - A Calendly booking over a member's booking is still recorded.
    - A cancel, a repeated cancel and an unknown invitee.
    - Ignored events and unreadable bodies.
    - A tenant without the feature.
    - The walking skeleton, steps 1 to 7.
  - The test imports helpers only from `calendly-support.ts`, `calendly-fixtures.ts` and `support.ts`.
- `THIRD_PARTY.md` has two new rows. `docs/DECISIONS.md` has eight `TSCHS07b` lines, three of them "reuse existing … instead of port".

Searched for existing code (rules 14 and 15):
- The source of the port is the owner's repository at the given commit, which was already cloned locally.
- On main I reused `verifyWebhookSignature`, `signWebhookBody`, `writeHold`, `setHoldState`, `cancelBooking`, `scheduleRecords`, the pattern of `inbox-hooks.ts`, `zod` (installed) and the test support of TSCHS05 and TSCHS07a.
- Nothing came from npm.

## Deviations

- **Step 5 of the walking skeleton.** `bookSlot` reads busy spans through the caller's own store. A slot id taken before the delivery is therefore refused by `findSlot` (`schedule_slot_unavailable`) for any member who can read the Calendly booking; that is step 4. To reach the hold check (`schedule_slot_taken`), step 5 books as a member whose read rule shows only bookings with source `manual`. That member still sees the slot as free, and the hold refuses it. This is written in DECISIONS.
- **Hold state.** The hold is written `confirmed`, not `held`, because Calendly has already booked the time. The sweep of TSCHS08 only touches `held` holds, so it cannot free a Calendly booking's time if a crash leaves the record out.
- **Answers the brief does not name** (all in DECISIONS):
  - A body that is not UTF-8 gets `401`, as the inbox route does.
  - A created event with invalid times or an end before its start gets `204` and writes nothing.
  - An invitee URI over 500 characters gets `400`.
  - A tenant that has the features but no usable binding throws, giving `500`, so Calendly sends the delivery again.
- **Reschedules.** Each invitee is its own booking: a reschedule arrives as a cancel of the old invitee plus a create of the new one. The source's tracking-token match, its `rescheduled` skip and its lead changes are not ported (they belong to TSCH2).
- **Test clock.** I added a test seam, `scheduleHookClock.now`, so the ±180 s and ±181 s checks are exact to the second and not flaky.

## Skipped

- None. No live Calendly check was needed: the deliveries are signed fixtures. The live connector check belongs to TSCHS06 and is in its HUMAN_TODO entry.

## UI_DEFERRED

- None. This step has no screen.
