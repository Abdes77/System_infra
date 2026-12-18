# TSCHS07b review: Calendly webhook route and invitee events

I reviewed this independently and formed my findings before reading the builder's report.

## Problems found

1. **Minor (test gap).** The brief says that a tenant that is not active answers `401` and writes nothing. The code does this: `tenantTakesHooks` checks `tenant_runtime.status`. But no test covered it. Only "a tenant without schedule.calendly" was tested.
   - Change: I added the test `a tenant that is not active: 401 for a proven delivery, nothing written` to `packages/server/test/schedule/calendly-hook.test.ts`. The test sets the tenant to `closed` through the migrator. It then sends a correctly signed delivery and checks that the answer is the same `401` body as for an unsigned delivery, and that no hold, audit row or outbox row was written.
2. **Note only, no change.** The test imports helpers from `./support.ts` (the schedule test support of TSCHS04a/05) as well as from `calendly-support.ts` and `calendly-fixtures.ts`. Read strictly, the brief allows only the last two. The point of that rule is that no helper comes from a `.test.ts` file, and that still holds. `support.ts` is a plain helper module.
3. **Note only, no change.** Calendly does not promise to deliver events in order. If `invitee.canceled` arrives before its `invitee.created`, the cancel finds no hold ("an unknown invitee changes nothing", as the brief says). The late create then books the time and nothing frees it. This behaviour is what the brief asks for. The daily sync of TSCHS08 is the right place to reconcile it.

## What I checked, and found correct

- **Where the tenant comes from.** The tenant id comes only from `schedule_route_find('calendly', key)`. The host and the body never decide it; the test sends B's route to A's host to prove this.
- **What happens before the signature is proven.**
  - Only three things are read: the route, the tenant's `tenant.schedule_calendly` row (which must hold the same route key and connection), and the box, opened with `openCalendlySigningKey(row)`.
  - The tenant runtime and the record store are touched only after the signature is proven.
  - Nothing is written before that point.
- **All the `401`s are alike.**
  - The same `errorResponse('UNAUTHENTICATED')` is returned for every case: a malformed, unknown or too-long key; a row that differs; a box that does not open; a missing, wrong, stale or future signature; a body that is not UTF-8; a tenant that lacks a feature or is not active.
  - The HMAC is always computed, with a fixed dummy key when there is no real one.
  - A malformed key skips the database lookup. That only reveals the key's shape, which the caller already knows. This is the same as the inbox route.
- **The signature check.**
  - It reuses `verifyWebhookSignature`, which compares in constant time with `timingSafeEqual` over the HMAC of the exact UTF-8 body.
  - The window is `Math.abs(...) > 180`: 180 s is accepted and 181 s refused on both sides, and the tests prove both.
  - There is no second HMAC implementation and no own HTTP call. I grepped for `createHmac` and `timingSafeEqual` in `schedule/` and the route.
- **Writes.**
  - Holds are written only by `writeHold` (`refuseOverlap: false`), or by `setHoldState` / `cancelBooking` for a cancel.
  - Records are written only through the `scheduleRecords(tenantId)` system store.
  - The booking id and command id are made first, and the record is created with the hold's ids.
  - Repeats are safe: the hold is found by `external_id`, and the partial unique index `(tenant_id, external_id)` turns a concurrent duplicate into a repeat. `writeHold` takes the settings row lock first.
  - A record that a crash left out is finished with the same ids.
- **Logging.** Nothing of the body or the key is logged or echoed. The error path logs `scrubError` with the key replaced, as `inbox-hooks.ts` does.
- **`413`.** It is enforced both by `bodyLimit` and by a byte count.
- **Third-party rows and headers.** `THIRD_PARTY.md` has rows for both ported files, and both files carry source headers (the owner's own code, the given commit). `docs/DECISIONS.md` has the "reuse existing … instead of port" lines. Nothing was copied from n8n or from the projects of SPEC section 4.
- **Frozen contract files.** None was changed.
- **Owed second look.** I appended the row the brief asks for to `autobuild/FABLE_OWED.md`.

## Commands run after my change

- `pnpm test packages/server/test/schedule/calendly-hook.test.ts`: 13 passed.
- `node tools/checks/egress-only.mjs`: ok. `pnpm check:no-crm-code`: ok.
- `pnpm verify`: `verify: ok`, exit 0.
- `pnpm kpi:k1 --gate`: `K1: 0 leaks (1530 cases, 0 failed; ...)`, exit 0.
