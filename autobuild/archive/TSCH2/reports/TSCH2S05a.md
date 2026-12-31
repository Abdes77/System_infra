STATUS: DONE

Verify: exit 0 in 1565 s

1,505 test files passed, 28 skipped; 57,694 tests passed, 50 skipped. The run was made after the last code change, with nothing beside it (`.tmp/tsch2-verify.log`). After it only the timing line in `autobuild/FINDINGS.md` and this report were written.

New test time: 1.9 s

(vitest JSON reporter of that run: `caller-holds.test.ts`, 12 tests; budget about 15 s.)

## Attempt 2

Attempt 1 failed on `grep -q 'concurrent' packages/server/test/schedule/caller-holds.test.ts`. The concurrency cases were there and passed, but the file never used the word: their group was titled "at the same moment". This attempt renamed the group to "concurrent calls" and the first case to "10 concurrent books of one caller on 10 free slots give one booking and one hold". No test body and no source code changed in this attempt; the rest of the work was read again against the brief and kept.

## Done when

- **Full verify:** the line above; it includes typecheck, lint and check.
- **`pnpm test packages/server/test/schedule packages/server/test/procedures/schedule.test.ts`:** 15 files passed, 234 tests passed, the group "concurrent calls" of `caller-holds.test.ts` among them.
- **`pnpm check:no-crm-code`:** `no-crm-code ok: 1434 files`.
- **New test time:** the line above.

## What was built

- `holds.ts`: `HoldCaller`, `HoldInput.caller` (written on insert, kept by a move), `HoldOptions.callerLimit` and the refusal `schedule_caller_booked`. The check runs in `writeHold` after the lock on the settings row and before the overlap query, in the same transaction, and matches kind and key together.
- `book.ts`: `BookSlotInput.caller` (a `TypeError` with a user as actor), the refusal as `ValidationError` on `slotId`, the kind alone in the audit detail (`callerKind`), and `callerBookings`, which reads the records through the given store by the holds' booking ids.
- `docs/HOWTO.md` and `docs/DECISIONS.md`: the lines the brief names, and one more decision line (below).

The concurrency case: 10 `bookSlot` calls on the tenant's `getTenantDb` pool. A wrapper of the store in the test holds back the slot check's answers until all 10 calls have read theirs, so every call has passed that check before any takes the lock. No sleeps.

## Searched (rule 14)

No search: the step is platform code. Reused: the lock of `writeHold`, `bookSlot` with its replay, and the store's `getMany`.

Deviations:

- **The same command twice at once for one caller answers the first booking.** The second call is refused `schedule_caller_booked` under the lock, because the first call's hold is the caller's live booking. `bookSlot` then looks for the hold of its own command, as it already did after `schedule_slot_taken`. Tested, and recorded in `docs/DECISIONS.md`.
- **`callerBookings` reads at most `GET_MANY_IDS_MAX` holds,** the limit of one `getMany` call. The rule leaves a caller at most one live future booking.
- **`support.ts`:** `memberOf` got a `read` option (default true, as before) and `holdsOf` also reads the two caller columns.
- **Outside "Owns":** one line in `autobuild/FINDINGS.md` (TSCH2-05a-1, the time of the verify).

Skipped: none. The step has no live check.
