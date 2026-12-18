# TSCHS05 review

No changes needed.

## What I checked

- **Every insert or move of a live hold goes through `writeHold`.** `grep schedule_holds` over `packages/*/src` finds writes only in `holds.ts`. `book.ts` only reads holds (`holdOfCommand`, and the live check in `cancelBooking`). `setHoldState` (holds.ts) only sets `held` to `confirmed`, or a live state to `cancelled`; it never inserts or moves a hold.
- **Lock before the check, in one transaction.** `writeHold` runs these as separate statements inside the caller's `commitChange`: `select … for update` on `tenant.schedule_settings` (no version bump), then the own row `for update`, then the overlap query, then the day count, then insert or move. A missing row, or `bindings` `{}`, throws `schedule_not_bound` (fail closed). The builder's report says that with `for update` removed, KS2 and the buffer race failed, so the tests do depend on the lock.
- **Overlap SQL.** It matches the brief's formula with buffers on both sides: `$3`/`$4` are the new span widened by `bufferedSpan` of `@erp/scheduling`, and `$5`/`$6` are the before/after buffers applied to the existing hold. It covers every source (no `source` filter) and excludes only the hold's own `booking_id` on a move. The day count uses `startOfLocalDay` in the settings' zone, so it follows daylight saving time.
- **A refused record write releases the hold.** `finish` releases it on the store's `ForbiddenError`, `ValidationError`, `NotFoundError` and `ScheduleTypeNotBoundError`, then rethrows the error unchanged. I checked the store's command log (`packages/records/src/store/commands.ts`): a replayed create answers through `readAgain`, so a repeated command after a half-done book finishes with the same ids.
- **The member path never uses the system store.** `book.ts` and `slots.ts` use only the `store` they are given; `records.ts` is not imported for its store.
- **Concurrency tests.** KS2 starts 100 `bookSlot` calls with `Promise.allSettled` through `k.db` (`getTenantDb`'s pool). It asserts 10 records, 10 live holds, no two overlapping, the same ids, and that every other call ends in `schedule_slot_taken` or `schedule_slot_unavailable`. The one-sided-buffer race asserts exactly one booking. Touching spans are accepted and buffer-only collisions refused.
- **No duplicates.** The slot and zone logic is `@erp/scheduling` throughout. The one helper change is the new export of `bufferedSpan`, which the engine's `free` now uses too. The binding is the existing `binding.ts`. The DECISIONS "reuse existing … instead of port" lines are present.
- **Deviations from the brief.** Each is recorded at the end of `docs/DECISIONS.md` and looks reasonable:
  - the command is looked up before the slot is re-checked;
  - a `cancelled` hold without a record re-runs the create on the same ids to get the store's refusal again, because the app roles cannot read `audit_log`;
  - `schedule_not_bound` is also answered for empty bindings.
- **Licences.** `THIRD_PARTY.md` has rows for `holds.ts`, `slots.ts` and `book.ts`, and the `@erp/scheduling` `slots.ts` row is updated. Each file has a header naming the source repository, branch and commit. The source is the owner's repository, so rule 15 applies; nothing comes from n8n or SPEC §4 projects.
- **Untouched files.** No frozen contract file, migration, `e2e/**` file or `packages/scheduling/test/**` file changed.

## Low-severity observations (no change made)

- **Releasing a hold whose record was written.** Suppose a member may create bookings but not read them, and a book stopped after its record was written but before the hold was confirmed. A repeat of the same command then gets `NotFoundError` from the store's replay (`readAgain`), and `finish` releases the hold of a record that exists. This needs both create-without-read rights and a crash mid-book. TSCHS08's sweep should treat a hold whose record exists as needing confirmation, not release.
- **Releasing a `held` hold whose record exists.** If the sweep releases a stale `held` hold whose record was in fact written, a repeated command answers that record while its time is no longer held. TSCHS08 should check for the record before releasing.

## Commands run

- `pnpm test packages/server/test/schedule/slots.test.ts packages/server/test/schedule/book.test.ts packages/scheduling`: 4 files, 46 tests passed (KS2 among them).
- `pnpm check:no-crm-code`: `no-crm-code ok: 960 files`.
- `pnpm verify`: `verify: ok in 822.6 s`, exit 0.

Frozen contract files changed by the step: none.
