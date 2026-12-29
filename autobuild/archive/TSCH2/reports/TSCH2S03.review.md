# Review of TSCH2S03

Verify: exit 0 in 1664 s

1,502 test files passed, 28 skipped; 57,636 tests passed, 50 skipped. The run was made after my last code change, with nothing beside it.

## Fixed

1. **Low to medium: a created event whose answer could not be read was given up for good.** Graph has made the event when it answers 201. If the body could not be read, `create_event` was refused as `invalid_answer`, not transient, so nothing would ask again: the event stayed in the calendar and the booking never learned its id. The comment beside the code already said the answer was read leniently, as Google's is. An unreadable answer now has no id, and the provider reports `invalid_answer` as transient. The same create is safe to repeat (`transactionId`).
   - File: `packages/server/src/connectors/types/microsoft-calendar.ts` (`create_event`, `read`).
   - Test: "a create whose answer cannot be read may be repeated, and finds the event it made" in `packages/server/test/schedule/microsoft-calendar.test.ts`, red before the fix; the option `unreadableCreate` in `calendar-fake.ts`.

## Not changed, for later steps

- **A repeated `transactionId` (owner's check, `docs/HUMAN_TODO.md` 12.TSCH2-2).** I searched as well and found no statement of Microsoft on what a second create answers. The three repeat rules are built as the brief pins them and are proven against the fake only.
- **Copies of a booked event (TSCH2S04).** `own` is true for every event that carries the extended property. If Outlook keeps that property when someone copies the event or turns it into a series (I could not check this), the copies would carry the same booking id and would not block time, also under TSCH2S04's rule that the booking must be in this tenant's `schedule_holds`. Google's connector treats such a series instance as busy. Comparing the event's id with the one the hold stored would close it.
- **Events in a calendar shared by someone else.** `get_event` and `delete_event` use `/me/events/{id}`, as the source does; the calendar id is only checked. Microsoft also documents `/me/calendars/{id}/events/{id}`. If the first form does not find an event of a shared calendar, its 404 counts as deleted and the event stays. Worth one delete in a shared calendar during the owner's check.
- `list_calendars` reads one page of 100 calendars, as the source does.

## Checked, no change needed

- **Requests:** the `calendarView` paths, `$top` up to 1,000, the UTC `Prefer` header, the `$expand` form, the delete path and the event fields agree with Microsoft's documentation, which I read. It shows `$expand` of an extended property on a single event, not on `calendarView`; the live check sends that request.
- **An answer's URL never reaches a request:** only `$skiptoken` or a numeric `$skip` is kept from a next link, on https, the exact host and no user part. It goes back as one query value. Links elsewhere are refused after one call.
- **All-day dates:** I worked through the two fixed zones by hand. Exact for offsets from -10 to +10 hours; from +11 to +13, and at -11 and -12, one day more, never one fewer. At +14 (Kiribati) a shifted event would be read a day early; its times are the same as those of -10, so the answer cannot tell them apart.
- **Repeat rules, own events, delete of a missing event, 401 and 503:** each has a test through the real gate that asserts the outcome.
- **Token and event text:** the token is only the placeholder in the `authorization` header. The test searches answers, errors, call records, audit rows and outbox rows for tokens, titles and addresses.
- **Reuse:** no second provider interface, HTTP client, OAuth or zone code. The input checks moved out of `google-calendar.ts` are the same code; Google's tests are unchanged and pass.
- **Sign-in:** no `revokeUrl`; TOAU's token reader accepts Microsoft's answer shape and its token sizes up to 16 KB.
- **Records:** five `THIRD_PARTY.md` rows with headers, `.env.example`, the `docs/HUMAN_TODO.md` item, the `docs/DECISIONS.md` lines. The edit in `registry.test.ts` follows from the new connector and removes no case. No frozen contract file changed.
- **Builder's deviations:** `$skip` paging, the shared input file, labels only in the client catalog and times sent in UTC are sound.

## Commands

- The "Done when" test command: 15 files, 264 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. `egress-only`, `env-example`, `check:licences`, `check:no-crm-code`: ok.
- `pnpm test:live schedule-microsoft` without the token prints the skip line. The live check was not run (no account).
- The full verify took over the gate's 1,000 s, as in the builder's finding TSCH2-03-1. No red test and no flake.
