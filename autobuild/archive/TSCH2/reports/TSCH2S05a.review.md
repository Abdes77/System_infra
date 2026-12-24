# Review of TSCH2S05a

No changes needed.

I changed no code and no test, so I did not run the full `pnpm verify` again (`autobuild/steps/TSCH2-common.md`, "Reviewers"). The builder's log `.tmp/tsch2-verify.log` ends with `TSCH2-EXIT 0 in 1565 s`, 1,505 test files and 57,694 tests passed, as the report says. The step changed no frozen contract file. I opened the builder's report only after I had my own findings.

## Checked

- **Lock order:** in `writeHold` the caller rule runs after the `for update` on the settings row and before the overlap query and the write, in the caller's one transaction. There is no second lock, hold writer or booking function.
- **Kind and key:** matched together in `CALLER_BOOKED` and in `callerBookings`, always with `tenant_id`.
- **Replay:** the command is looked up first. The same command twice at once answers the first booking. A refused command sent again after the caller booked something else is refused `schedule_caller_booked`, because the retaken hold passes the same rule.
- **`callerBookings`:** ids come from this tenant's holds and records only from the given store's `getMany`, which re-checks rights and keeps the order of the ids, so the answer is by the holds' start time.
- **Other writers:** the sweep and the Calendly events pass no `caller` and no `callerLimit`, so they behave as before; a move does not touch the caller columns. A member's booking passes no caller.
- **Keys:** the audit detail holds the kind only, and the event and the refusal hold neither kind nor key.
- **Documents:** `docs/HOWTO.md` has added lines only, and the `docs/DECISIONS.md` line of the brief is there.

## Do the tests prove it

I broke the code five times, ran `caller-holds.test.ts`, and restored the code each time:

| Change | Result |
| --- | --- |
| caller rule moved before the lock | the 10 concurrent books case fails: 10 bookings instead of 1 |
| a refused caller no longer looks for its own command | the repeated `commandId` case fails |
| `callerBookings` ignores the kind | the "another caller" case fails |
| the rule ignores `ends_at > now` | the "past booking" case fails |
| `writeHold` ignores the kind | **no test fails** |

The last one is not a gap that valid data can show: the check constraint of migration 3731 allows only a record id for a lead and 64 hex characters for a visitor, so two kinds never share a key. The query itself does match both.

## Left as it is

- **Low, for TSCH2S05a2:** `bookSlot` finds a system command by `commandId` alone, not by caller. A system caller that sends another caller's `commandId` gets that caller's booking. The brief asks for this replay, and the brief of TSCH2S05a2 closes it by making the id itself for leads and visitors. That rule must stay.
- **Low:** when a member sets a booking's record to `cancelled` without `schedule.cancel`, the caller stays refused until the sweep cancels the hold (it runs every 10 minutes). The brief defines the rule on holds, and the time slot itself behaves the same way.

## Commands

- `pnpm test packages/server/test/schedule packages/server/test/procedures/schedule.test.ts`: 15 files, 234 tests passed.
- `pnpm check:no-crm-code`: exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
