# TSCHS09 · Procedures of the schedule

## Outcome

The schedule's work is reachable through the API with the right feature, grant and record
rights, and each procedure is covered by the isolation suite and the read-only stage matrix.
Design `docs/design/part-37.md` 4, 5; `autobuild/SPEC.md` Q37.33, Q37.35, Q37.38; nine
procedures (`docs/DECISIONS.md`, "TSCH (plan): two procedures beside the spec's seven…").

Contract `packages/api-contract/src/contract/schedule.ts` (registered in `contract/index.ts`,
`effect` on each, `docs/HOWTO.md` "Set `effect` on a new procedure"), on the pattern of
`contract/inbox.ts`; inputs and outputs in zod, the settings schema imported from
`packages/api-contract/src/schemas/schedule.ts` (TSCHS04b):

| Procedure | Feature, grant | Effect | Input → output |
| --- | --- | --- | --- |
| `schedule.settings.get` | `schedule.core`, `customize` | read | – → `{ rules, version, binding: { bound, issues }, calendly: { connected, connectionId, syncedAt, errorCode } }` (never a route key, URI or key) |
| `schedule.settings.set` | `schedule.core`, `customize` | change | `{ rules, expectedVersion }` → as `get` |
| `schedule.settings.bind` | `schedule.core`, `customize` | change | – → `{ binding }` (`VALIDATION` issues by key) |
| `schedule.calendly.connect` | `schedule.calendly`, `customize` | change | `{ connectionId }` → as `get`'s `calendly` |
| `schedule.calendly.disconnect` | `schedule.calendly`, `customize` | change | – → as `get`'s `calendly` |
| `schedule.slots` | `schedule.core` | read | `{ from?, days? }` (days 1–31) → `{ timeZone, slots: { id, startsAt, endsAt }[] }` |
| `schedule.book` | `schedule.core` | change | `{ slotId, title, customer: { name, email?, phone? }, location?, notes?, commandId }` → the booking row |
| `schedule.cancel` | `schedule.core` | change | `{ bookingId, commandId? }` → the booking row |
| `schedule.bookings.upcoming` | `schedule.core` | read | `{ limit? }` (1–100) → booking rows |

Handlers `packages/server/src/procedures/schedule.ts` (registered in `procedures/index.ts`), thin
over TSCHS04a, TSCHS04b, TSCHS05 and TSCHS07a (`calendly` of `settings.get` comes from
`tenant.schedule_calendly`): the member procedures use the caller's `ctx.store` only
(source `manual`), so a booking the caller may not read is `NOT_FOUND` and one they may not
create or update is `FORBIDDEN`; errors mapped as `procedures/inbox.ts` maps them
(`schedule_not_bound`, `schedule_binding_stale` as `VALIDATION` path `schedule`;
`schedule_slot_taken`, `schedule_calendly_connected` as `CONFLICT` with the reason;
`schedule_slot_unavailable`, `schedule_day_full` as `VALIDATION`; `ScheduleSettingsConflictError`
as `CONFLICT` reason `schedule_settings_version`). A connection id of another
tenant or of another connector is `NOT_FOUND`.

Isolation: `packages/server/test/isolation-inputs/schedule.ts` (as `isolation-inputs/inbox.ts`): a
valid call per procedure; `cancel` swaps in B's booking id (`NOT_FOUND`, nothing of B changed),
`calendly.connect` swaps in B's connection id; the world (`packages/server/test/isolation/world.ts`
and `isolation-inputs/types.ts`) binds each tenant's schedule and gives it a booking and, where
needed, a `calendly` connection against the gate's fake. The read-only stage matrix
(`packages/server/test/billing-stage/matrix.test.ts`) calls them from these inputs.

Procedure table: `packages/api-contract/test/contract.test.ts` holds the contract against the
table of `docs/ARCHITECTURE.md` section 10 ("## 10. API contracts"). Add these rows (added lines
only, after the `inbox.*` rows, in their format):
- `schedule.settings` (feature `schedule.core`, grant `customize`) | `get`, `set`, `bind`
- `schedule.calendly` (feature `schedule.calendly`, grant `customize`) | `connect`, `disconnect`
- `schedule` (feature `schedule.core`, no grant) | `slots`, `book`, `cancel`
- `schedule.bookings` (feature `schedule.core`, no grant) | `upcoming`
Each row carries a short note in parentheses (track TSCH, `docs/design/part-37.md` §4).

Tests `packages/server/test/procedures/schedule.test.ts` (as `procedures/inbox.test.ts`): each
procedure's happy path through the API; feature off → `NOT_FOUND`; a member without `customize`
→ `FORBIDDEN` on the settings and Calendly procedures; a viewer cannot book or cancel; the same
`commandId` books once; no answer holds a key, token or route key.

Reuse before port (builder rule 15): each dropped piece gets a line `TSCHS09: reuse existing
<thing> instead of port` in `docs/DECISIONS.md`.

## Read

- `autobuild/SPEC.md` Q37.38; `docs/HOWTO.md` "Set `effect` on a new procedure"
- `packages/api-contract/src/contract/inbox.ts` lines 1–160; `contract/index.ts`
- `packages/server/src/procedures/inbox.ts` lines 1–140; `procedures/index.ts`
- `packages/server/test/isolation-inputs/inbox.ts`, `types.ts`; `packages/server/test/isolation/world.ts` lines 640–720
- `packages/server/test/procedures/inbox-admin.test.ts` lines 1–80 (test shape)
- `packages/api-contract/test/contract.test.ts` lines 1–75; `docs/ARCHITECTURE.md` lines 1580–1595 (the `inbox.*` rows)
- `grep -n '^export' packages/server/src/schedule/*.ts`; then `packages/server/src/schedule/calendly.ts` only for the signatures of `connectCalendly` and `disconnectCalendly`

## Owns

- `packages/api-contract/src/contract/schedule.ts` (new), `contract/index.ts` (one line)
- `packages/server/src/procedures/schedule.ts` (new), `procedures/index.ts` (one line)
- `packages/server/test/isolation-inputs/schedule.ts` (new), `isolation-inputs/types.ts`, `packages/server/test/isolation/world.ts` (additions)
- `packages/server/test/procedures/schedule.test.ts` (new)
- `docs/ARCHITECTURE.md` section 10 (four added rows)
- Measurement output as `pnpm kpi:k1` writes it (`autobuild/kpi.json`, `docs/KPI_LOG.md`)

## Do not change

- Every frozen file; `packages/server/src/schedule/**` except to fix a bug you prove with a test; the tests of TSCHS04a–TSCHS08; `e2e/**`.

## Interfaces

- Provides the procedures that the screens of `autobuild/UI_DEFERRED.md` (TSCHS10) will call.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/procedures/schedule.test.ts packages/api-contract/test/contract.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts` passes
- `pnpm kpi:k1 --gate` passes with the nine `schedule.*` procedures covered (run it in the background)

## Out of scope

- Screens (TSCHS10); attack cases and the matrix (TSCHS11); AI tools (TSCH2).

## For the reviewer (independent: you did not see the work)

This decides who may do what. Check each procedure's feature, grant and `effect`; that member
procedures never use a system store; that an id of another tenant or an unreadable booking is
`NOT_FOUND` with nothing changed; that `settings.get` and the Calendly answers never return a
secret, route key or subscription URI; that every procedure has an isolation input that really
exercises the swap. A duplicate of existing code is a MUST finding. Do not read
`autobuild/reports/TSCHS09.md` before you have formed your own findings. Then append one row to
the table of `autobuild/FABLE_OWED.md`, in its format:
`| TSCH | TSCHS09 | independent review of the schedule procedures (grants, features, store rights) done on Opus at high; Fable second look owed | autobuild/archive/TSCH/FABLE_OWED.md |`.
