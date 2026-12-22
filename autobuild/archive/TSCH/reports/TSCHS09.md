STATUS: DONE

# TSCHS09 · Procedures of the schedule

Built: contract `packages/api-contract/src/contract/schedule.ts` (registered in `contract/index.ts`), with the nine procedures. Each one has its feature, grant and `effect` as the brief's table gives them. Handlers are in `packages/server/src/procedures/schedule.ts` (registered in `procedures/index.ts`). The isolation inputs are in `packages/server/test/isolation-inputs/schedule.ts`, with world and `TenantIds` additions. API tests are in `packages/server/test/procedures/schedule.test.ts`. Four rows were added to `docs/ARCHITECTURE.md` §10, and five lines to `docs/DECISIONS.md`.

## Done when

1. `pnpm verify` exits 0
   - Ran `pnpm verify` in the background. End of its output: `Test Files 904 passed | 18 skipped (922)`, `Tests 32697 passed | 31 skipped`, `verify: pnpm test ok in 638.3 s`, `verify: ok in 638.5 s`, exit 0.
2. `pnpm test packages/server/test/procedures/schedule.test.ts packages/api-contract/test/contract.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts` passes
   - Output: `Test Files 4 passed (4)`, `Tests 589 passed (589)`.
   - With `--reporter=verbose`, the isolation suite lists every one of the nine `schedule.*` procedures:
     - the valid call for each;
     - A's session on B's host, and B's outsider;
     - the swap cases `schedule.cancel` (B's `scheduleBookingId`) and `schedule.calendly.connect` (B's `scheduleCalendlyConnectionId`).
3. `pnpm kpi:k1 --gate` passes with the nine `schedule.*` procedures covered (run in the background)
   - Output: `K1: 0 leaks (1561 cases, 0 failed; tenant tables covered 68 of 68; tenant procedures covered 140 of 140; tenant jobs covered 34 of 34)`, exit 0. It wrote `autobuild/kpi.json`.

What `schedule.test.ts` proves (24 tests):
- **Feature off:** all nine answer `NOT_FOUND`, and the Calendly ones are also `NOT_FOUND` with `schedule.core` alone.
- **Grant:** `FORBIDDEN` on the five settings and Calendly procedures for sales, viewer and limited.
- **Settings:**
  - `get` returns the defaults, version 0 and no link.
  - Before binding, every member procedure answers `schedule_not_bound`.
  - `bind` works, and `set` works at the expected version.
  - A stale version is `CONFLICT` `schedule_settings_version`, and nothing is written.
  - Rules the schema refuses answer 400.
  - A broken binding answers `schedule_binding_stale` until bound again.
- **Slots:** the happy path; `days` out of range answers 400; `from` `invalid_date`.
- **Book:**
  - Goes through the caller's store (status `confirmed`, source `manual`).
  - The same `commandId` books once, with one hold.
  - `schedule_slot_unavailable`, `schedule_slot_taken` (a hold the store does not show) and `invalid_format` of `commandId`.
- **Viewer:** booking and cancelling are `FORBIDDEN`, and the hold is released.
- **Not readable:** a member who cannot read bookings gets `NOT_FOUND` from `cancel`, and so does another tenant's booking; neither is changed.
- **Cancel and upcoming:** `cancel` cancels and gives the time back, and a second cancel changes nothing. `upcoming` checks its limits.
- **Calendly:**
  - Another tenant's connection, an `http` connection, an unknown id and a non-uuid all answer `NOT_FOUND`, and no call reaches the fake.
  - A refused call answers `schedule_calendly_call_failed` (`current_user:http_401`).
  - `connect`, then `settings.get` shows the link, and a second connect is `CONFLICT` `schedule_calendly_connected`.
  - `disconnect` deletes the subscription.
- **Secrets:** no answer of the file holds the token, the route key, the signing key or the subscription URI or its id.

## Deviations

- `packages/server/test/billing-stage/matrix.test.ts`: added `schedule.settings.get`, `schedule.slots` and `schedule.bookings.upcoming` to the test's hard-coded list of `read` procedures. Without this, its classification test fails on any new `read` procedure. This is how the inbox procedures were added there; it adds checks and loosens none. The matrix calls each procedure without input, as it did before; it does not read the isolation inputs.
- In the isolation world, the shared role `x_admin` gets every right on the CRM booking type. Without it, the owner cannot book.
- The world does not link A's Calendly: the job entry `schedule.calendly.sync` of TSCHS08 links A itself and would fail with `schedule_calendly_connected`. The valid calls of `schedule.calendly.connect` and `.disconnect` start the Calendly fake in `prepare` and close it with `onTestFinished`, so the gate is the fake only for that one test.
- Choices recorded in `docs/DECISIONS.md` (TSCHS09 lines):
  - Error mapping: a Calendly call failure is `VALIDATION` `schedule_calendly_call_failed` at path `calendly`, and `SecretsUnavailableError` is `VALIDATION` `secrets_unavailable`.
  - `upcoming` answers `{ rows }`, with a default limit of 20.
  - Rules are validated by the contract schema, so a refusal is 400 `BAD_REQUEST`.
- Rule 14/15 search: none. This step is platform glue (procedures over existing schedule modules), so there was nothing generic to look up. The existing code is reused and nothing was ported; DECISIONS has the line `TSCHS09: reuse existing … instead of port`. The reused code: `bookSlot`, `cancelBooking`, `upcomingBookings`, `scheduleSlots`, `setScheduleSettings`, `bindSchedule`, `connectCalendly`, `disconnectCalendly`, `mapped` of `procedures/records.ts` and `readable` of `inbox/leads.ts`.
- Rule 16: no screen was built. The screens that call these procedures are TSCHS10's step (`autobuild/UI_DEFERRED.md`), so there is no new UI_DEFERRED line.

## Skipped

None. The Calendly calls run against the fake behind the real gate; no live account is needed.
