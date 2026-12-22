# TSCHS09 review (independent, Opus at high)

No changes needed. I found no problems in the code or the tests.

I changed one file: `autobuild/FABLE_OWED.md` got the row the brief asks for (`| TSCH | TSCHS09 | independent review of the schedule procedures ... |`).

## What I checked

- **Feature, grant and effect of each procedure** (`packages/api-contract/src/contract/schedule.ts`):
  - `settings.get`, `.set` and `.bind` use `schedule.core` + `customize`. `get` is read; `set` and `bind` are change.
  - `calendly.connect` and `.disconnect` use `schedule.calendly` + `customize`. Both are change.
  - `slots` and `bookings.upcoming` use `schedule.core` with no grant. Both are read.
  - `book` and `cancel` use `schedule.core` with no grant. Both are change.
  - All of this matches the brief's table. `days` is limited to 1–31 and `limit` to 1–100.
  - Both feature keys exist and are off (`packages/config/src/features.ts`).
- **Member procedures use the caller's store only** (`packages/server/src/procedures/schedule.ts`):
  - `slots`, `book`, `cancel` and `upcoming` pass `t.store` to `scheduleSlots`, `bookSlot` (source `manual`), `cancelBooking` and `upcomingBookings`.
  - `scheduleRecords` (the system store) is never imported.
  - The booking rows returned by `store.create`, `get`, `update` and `list` come back without hidden fields.
- **Not found, with nothing changed:**
  - `cancel` first goes through `readable()`, which turns a `ForbiddenError` into null and so into `NOT_FOUND`. This covers a caller with no read right on the type, a row the caller cannot see, another tenant's id, and an id that is not a UUID (`store.get` returns null).
  - `cancelBooking` writes nothing before its own `store.get` and `store.update`, so a viewer gets `FORBIDDEN` with the hold left as it was.
  - `connectCalendly` refuses another tenant's or another connector's connection id with `ConnectionNotFoundError` (mapped to `NOT_FOUND`). This happens before any route claim or call, and the test checks that the fake received no request.
  - A missing connection during `disconnect` is a `callConnector` refusal, not a throw, so the link can still be removed.
- **Secrets:**
  - `settings.get`, `connect` and `disconnect` answer only `connected`, `connectionId`, `syncedAt` and `errorCode` (from `calendlyOf`).
  - The `ScheduleCalendlyCallError` message is `<operation>:<code>`.
  - The test file collects every answer and checks none holds the token, the route key, the subscription URI or its id, the signing key, `whsec_`, or the names `routeKey`, `signingKey` and `subscriptionUri`.
- **Error mapping:**
  - `schedule_not_bound` and `schedule_binding_stale` → `VALIDATION`, path `schedule`.
  - `schedule_slot_taken`, `schedule_calendly_connected` and `schedule_settings_version` → `CONFLICT` with the reason.
  - `schedule_slot_unavailable`, `schedule_day_full` and `invalid_date` → `VALIDATION`, through `mapped` of `records.ts`.
- **Isolation inputs:**
  - The `cancel` swap puts B's booking id into the input; the suite checks the swapped id is in the input, that the answer is refused, and that B's fingerprint over every tenant table (including `schedule_holds` and `schedule_calendly`) is unchanged.
  - The `connect` swap puts in B's connection id, which is refused before the link state is read.
  - The valid calls of `cancel` and `connect` answer 200.
  - Every `schedule.*` procedure also has its cases for A's session on B's host and for an outsider.
- **Reuse (rule 15):** the handlers are thin wrappers over the `schedule/*` functions from TSCHS04a–TSCHS08, with `mapped` and `readable` reused. `boundSchedule` is four lines of glue. There is no duplicate implementation.
- **Docs and scope:**
  - The four rows in `docs/ARCHITECTURE.md` §10 come after the `inbox.*` rows; `contract.test.ts` passes.
  - The `docs/DECISIONS.md` lines were appended only at the end.
  - The step changed no frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) and nothing under `packages/server/src/schedule/**`.
  - Nothing was copied, so `THIRD_PARTY.md` needs no new row.
  - No UI was added.

## Commands run

- `pnpm test packages/server/test/procedures/schedule.test.ts packages/api-contract/test/contract.test.ts`: 38 passed.
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts`: 551 passed, including every `schedule.*` case.
- `pnpm kpi:k1 --gate`: 0 leaks; 1561 cases, 0 failed; tenant procedures covered 140 of 140; exit 0.
- `pnpm verify`: ok (904 files and 32697 tests passed, 18 files and 31 tests skipped); exit 0.
