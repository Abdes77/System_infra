STATUS: DONE

# TWS2S02 · A booking, stored first

`POST /_s/book` books an offered time for a visitor; `GET /_s/book/done` shows a person without script the booking he has. What was typed is stored first, the entry's id is the command of the booking, and outcome and release of the entry are one change (`finishBooking`).

## Done when

**The tests named first**, over the real app (`packages/server/test/sites/booking/book.test.ts`, `per-day.test.ts`, `finish.test.ts`):
- Ten visitors on one time: one `booked`, nine `taken` with 12 new times each, and one of the nine books one of them.
- The same sending twice, and 20 at once from 20 addresses: one entry, one booking, one outcome, equal answers, and the numbers of the day counted once.
- Book, cancel, the first request again: `nothing`, and nothing written. Under a newer cookie or none: `again`.
- A process that dies at six points (after the entry; after the time is held; after the record; after the booking; before and after the last change), then the same sending again: one of each. Also a day later with the offer run out, after a cancelling in between, and after somebody else took the time. "Dies" is simulated: the change never returns and no further statement of that request is made. No process was killed with SIGKILL here; that is S03's and S07's.
- Another visitor's time, one never offered, malformed ones: one equal answer, nothing booked. A used ticket with other words: asked once more, nothing stored.
- One address, and one person with many addresses, leave the rest of the site's day to others.

**No booking without an entry; no other person and no id but the booking's own in the answer; the marked values**: "what stands where" in `book.test.ts` searches every table the migrator can read, the log, errors, headers and bodies.

Where a visitor's words stand, for S08:

| Value | Tables |
| --- | --- |
| name, e-mail, phone, note | `tenant.site_entries`; of the record store `tenant.audit_log` (only `record.create` of the booking), `tenant.record_versions`, `tenant.records`. `tenant.search_index` is also the record store's; the test leaves it out of the comparison, because it is filled later |
| landing address, campaign | `tenant.site_entries`, `tenant.site_outcomes` |
| hash of the token | `tenant.schedule_offers`, `tenant.schedule_holds`, `tenant.site_entries` (`reference`) |
| cookie, token | nowhere |

The lead's own places (`erase-leaves.test.ts`) come on top once `sites.entry` has run. This test does not run that job.

**Every ceiling at its number and one above, with both kinds of entry**: hour, address, /56, /48, mailbox, number, site, and the 50 stored attempts, in `per-day.test.ts`. The setting is read, changed and bounded (0, 500, -1, 501, 1.5, a text) in `packages/server/test/procedures/settings-module.test.ts`.

**S02-MORE, point 1**: before and after the quarter of the times and the half of the bookings, with and without script, the next day, another site: `per-day.test.ts`. Point 2: `booked` has `timeZone`, also in the answer of `/_s/book/times`.

**`static.sh`**: lint exit 0, typecheck exit 0, check exit 0.

**Tests**, each group alone, on the same code:
- `npx vitest run packages/server/test/sites packages/server/test/schedule`: 97 files, 1829 passed.
- `npx vitest run` over packages/server/test/{isolation,settings-module,limits,export,assistant}, inbox/{ai,leads} (the inbox tests that book, unchanged), three files of procedures, api-keys/leak, packages/server-admin/test/{lifecycle,export-delete,settings-presets}, packages/{settings-registry,site,api-contract,i18n}, packages/records/test/owner: 343 files, 13579 passed.

**Planted faults**: 19 in the step's own guards, one at a time, each red and each taken out again.

**Other runs**: `tools/build/functions.mjs site` builds with 0 warnings. A trial of KWS9's part (d) with 10 cases a way through every driver: 0 done twice, 0 lost. The whole KWS9 was not run.

## What was built

- `packages/server/src/sites/booking/`: `book.ts` (the two addresses), `stored.ts` (claim, ceilings and entry in one change), `finish.ts`, `fields.ts`, `shared.ts` (taken out of `routes.ts`); `ceilings.ts` extended.
- `schedule/booking-callers.ts`: `command` of a `website_visitor`, `cancelledId` in a refusal, `cancelForSystem`; `emailDetail` and `phoneDetail` exported. `schedule/holds.ts`: `holdOfBooking`.
- The setting `booking.per_day`, the line `booking` in `DOOR_RULES` and its driver.
- The part `booking` draws the answers `errors`, `taken`, `again` and the door's question as plain forms, with words in ar, en, sv.

Used: nothing was searched for; the step is platform-specific and needs no parser, protocol or format. No dependency was added and no file copied.

Other tracks' files:
- TWS8: `entries/read.ts` (`reference` of a booking is its time alone), `entries/place.ts` (every address under `/_s/` is ours, not only `/_s/form`), `entries/answer-page.ts` (`wordsQuery` exported).
- TWS1: `sites/outcomes.ts` (`outcomeOfSource`), `sites/settings.ts`. TWS18: `door/rules.ts`, `door/drivers.ts`.
- The data export: `packages/server-admin/src/lifecycle/export-columns.ts`, see Deviations.
- A comment in `packages/api-contract/src/contract/site-entries.ts`.
- Tests changed because they list things: `settings-module.test.ts` (the module `sites` now has two settings a company sees), `packages/site/test/parts/booking.test.tsx` (the states).

Deviations:
- **The data export had to change too.** Point 10 names `read.ts` alone, but the export wrote `site_entries.reference` whole, and so the hash. It now gives the time alone; `export-secrets.test.ts` has the case.
- **An attempt is stored only where the company has `sites.forms`.** The procedures and the notice that show entries are behind that key, so without it nobody could see, accept or discard one. Storing for the others needs a change in TWS8's files, and there point 4 says to stop at the plain refusal. The visitor's answer is the same.
- The sum after half of the bookings is asked of a script alone. Somebody without script would otherwise be `suspect`, and so never book.
- An entry closed as `repeated` answers a repeat with the live booking, not with `again`: its first answer was that booking.
- A booking made and then cancelled before its entry was finished is finished and answered `nothing`; the enquiry still becomes a lead.
- `finishBooking` cancels only a booking that this entry's own command made and that has no outcome.
- The ceilings are counted inside the change that stores the entry, after the claim. That is what counts 20 equal sendings once.
- The part got its plain forms now, not in S04: point 2 wants the errors beside the fields.
- Most tests were written after the code.
- Ten lines in docs/DECISIONS.md.

Refused: nothing.

Skipped: no browser suite was run (`pnpm test:e2e`, `pnpm test:a11y`), and the new forms of the part were not looked at in a browser; S04 and S07 do both. No live check was needed, so there is no line in docs/HUMAN_TODO.md.

For the track session:
- S03: the job `sites.bookings.full` has the payload `{ siteId, over: '<day>' }`. Until it is defined, its event ends as a failure `unknown_job`. It can come more than once a day (a first telling that failed, a number raised during the day), so the job has to tell once a day. With `booking.per_day` 0 it comes with the first attempt.
- S03: entries are closed with the codes of the schedule, `booking_not_valid`, `booking_not_allowed` and `repeated`. `outcomeOfSource(tx, 'booking', bookingId)` finds an outcome. A booking cancelled before its entry was finished leaves a counted outcome with a cancelled hold: point 2 of S03 takes it back.
- S04: the page with the free times has to carry the first page's address in the hidden field `from` of the form that books; on `/_s/book/times` the same name is the wanted day. The question of the door shows the typed words but not the chosen time, for the page has no time zone there.
- S04: `taken` may have no times (`slots: []`, without `timeZone`).
- The switch `sites.forms` decides whether a company sees any entry of a booking. Whether the entries should open with `sites.booking` too is a question for TWS8.
- The commit af43f5ad2 (wip) was made by the orchestrator while the tests ran; the code has not changed since.
- One point for the track session, told in the final message.
