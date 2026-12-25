# TUI17, the forms repairs: review

Reviewer: an independent Claude session that did not see the work (docs/REQUIREMENTS.md section 12).

Reviewed: `git diff f3e57d32b HEAD` at fc1f60bf4, code first, then `autobuild/reports/TUI17-forms.md`.
Everything is uncommitted. No frozen contract file changed.

Result: the three repairs are right in their aim. Four faults in them, all repaired with tests.
Nothing found crosses a tenant or tells a caller what they may not read.

## Faults found and repaired

1. **A very large stored limit still became "no limit" after a save (medium).** The save read the
   stored values into JavaScript and wrote them back. A stored `1e400` is Infinity there and is
   written as `null`, so saving any other rule removed the limit for good. Other large numbers would
   lose digits. Now the database keeps what the save does not write.
   `packages/server/src/schedule/settings.ts` (`writtenOf` replaces `unreadOf`; the upsert).
   Test: `packages/server/test/schedule/settings.test.ts`, "exactly as stored"; it failed before.
2. **A refused save could show nothing at all, and offered no way on (medium).** The server's schema
   is strict: a member an older server does not know refuses the whole save. For a member in a span of
   hours the page took the span for a field, found none and showed no message. For one at the rules it
   said "That did not work. Try again.", and every try failed until the page was loaded again. Now
   both show that message and the button "Load the new values", which works; what is typed stays
   until it is pressed. `scheduling/model.ts` (`problemOfIssue`), `scheduling.tsx`.
   Tests: `apps/client/test/scheduling.test.tsx`, three cases (rules, week, span).
3. **An unknown member beside the seven days was dropped (low).** Repair 1 of the first report kept
   unknown members of the rules and of a span, not of `weekly` itself. An untouched save deleted it.
   `scheduling/model.ts` (`unknownWeekly`). Test: `apps/client/test/scheduling-model.test.ts`.
4. **"Unsaved changes" could stay on with nothing typed (low).** When the answer to a save brought an
   unknown member while something was typed, the form lacked it: typing the old value back still
   counted as unsaved, and the next save left the member out. `afterSave` now takes such members from
   the answer. Test: `scheduling-model.test.ts`.

One line added to `docs/DECISIONS.md`.

## The four questions

**1. Reading the daily limit.** As asked, for every caller. All read it through
`readScheduleSettings`; no other code reads `rules` of `tenant.schedule_settings`.

| Caller | Uses the limit | Checked by |
|---|---|---|
| Free times, member's booking, settings page (`procedures/schedule.ts`) | yes | run |
| AI, website visitor, signed-in user (`booking-callers.ts`) | yes | AI run; the other two share `reachOf` and `bookOffered`, read |
| Clean-up job, when it moves a hold (`sweep.ts`) | yes | read; its tests pass |
| Calendly events, calendars (`busy.ts`, `sync.ts`) | no, they use other rules | read |

Run with stored values: 51, 1e300, 1e400, 50.9, 2.7, 0.5, 0, -3, text, empty text, true, an array, an
object, null. NaN cannot be stored in `jsonb`; the function itself would hand NaN on.

**2. The save that keeps values.** An unknown rule, an unknown member of the week or a span, and an
invalid value are refused (400) also when the same value is stored already, and nothing is written.
The answers do not hold the stored content. A stale version is still refused (409). The other tenant's
row is untouched. The audit row and the event hold names of known rules only, and only of changed
ones. An administrator gets rid of an unreadable value by setting that rule. All run through the API.
Limits of it: see "What stays open", 1 and 2.

**3. The form's unknown members.** A newer server takes back what it gave: by reading of the schema,
as no newer server exists. An older one refuses the whole save and writes nothing (run). The question
about unsaved changes is right: unknown members alone do not raise it (run), after repair 4.

**4. Existing expectations.** None loosened. Two were made stricter (`conversation-header`,
`conversation-templates`); every other test change adds.

## Booking past the limit, with the fault planted (asked by the chain session)

Fault: `rulesOf` in `settings.ts` reads an unreadable limit as `null`. Real server code and database,
stored limit 0 (counts as one a day), one meeting already on that day. Same command both times.

| Booking | Test | With the fault | Without it |
|---|---|---|---|
| AI, whole turn: scripted model, real `book_meeting` tool | `schedule/ai-tools.test.ts` (new) | went through: holds `manual` and `ai`, "Booked: Monday, March 3 at 12:00 PM" | refused: "That time is no longer free", one hold |
| AI, `bookOffered`, only the lock sees the full day | `schedule/booking-callers.test.ts` | went through: `status: booked` | refused: `schedule_day_full` |
| Member, `schedule.book` through the API | `procedures/schedule.test.ts` (new) | went through: 200, two holds | refused: 422, one hold, the day has no free time |
| Member, `bookSlot` with stored 1.5 and 100 | `schedule/book.test.ts` | fails at the free times, before its booking | refused: the 51st, `schedule_day_full` |

The fault was taken out again. In the run without it, the AI turn test failed once on my own wording
(I expected "refused", the tool says "rejected"); corrected, it passed in the full run below.

## What stays open

1. Setting a rule to exactly the value shown in place of an unreadable one (50 for a stored 100) is no
   change, so the stored one stays. It counts the same today. A later server that takes 100 would
   then use 100. To get rid of it, choose another value first.
2. An API caller that leaves `maxPerDay` out sets "no limit", as the contract says of a missing rule.
   Over an unreadable limit that is a change and is stored.
3. An older server that meets a span with a member it does not know cannot read the hours at all and
   works with the default hours, Monday to Friday 09:00 to 16:00, for bookings too. This was so before
   and is by design of `rulesOf`; it matters only after a rollback from a server with such a member.
4. While servers of two versions answer at once, a tab that read from the older one lacks the newer
   rule; its save to the newer one puts that rule's default. The version is the same, so there is no
   conflict. A server that treats a missing rule as "unchanged" would need a change of the contract.
5. The page does not say that a shown value stands in for an unreadable one (also in the first report).

## What I ran

- Start: HEAD fc1f60bf4, clean tree, database identifier 7722765663219587943. All tests in `in.sh`.
- Before any change: the four scheduling test files, 118 passed.
- After the repairs: `test/schedule`, `procedures/schedule`, `procedures/inbox-ai`,
  `inbox/whatsapp/templates`, `isolation/schedule`, `inbox/ai/tools`, and the client's scheduling and
  page-data tests: 29 files, 605 passed. The five changed files of `packages/runtime/test`: 237 passed.
- 14 planted faults, one at a time, each caught, each taken out: for the form, members not sent or not
  compared (rules, week), not copied (span), kept old after a save, the span as a field, no way on; for
  the server, a fraction rounded up, no number as the lowest, the limit as its default, nothing kept, a
  changed rule not written, the old value winning.
- Two more for the tests the first review added: the drawer sending empty notes, and an AI draft sent
  with a changed text: caught. Then the booking runs above.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: passed, once each. After them only `docs/DECISIONS.md`
  and this report changed.
- No test failed on a time limit. Failures on the way: two wrong expectations in my new AI test, and
  one existing test that needs its neighbours, when a name filter ran it alone. One command of mine
  hung on its own input and was stopped.
- The logs of the three checks lay for a moment in the session's scratchpad, not in a folder of my own.
  I removed those three files.

## What I read

- `settings.ts` and its callers: `procedures/schedule.ts`, `booking-callers.ts`, `book.ts`, `holds.ts`,
  `slots.ts`, `sweep.ts`, `calendly-events.ts`, `inbox/ai/tools/schedule.ts` (the parts that use the
  rules); of `calendars/busy.ts` and `sync.ts` only the lines that read them; `packages/scheduling`
  (`rules.ts`, in part).
- The contract's schema `schedule.ts`; the table's migration (its constraints).
- The page `scheduling.tsx`, `model.ts`, part of `hours.tsx`; the whole diff with all its tests.

## Not checked

- No real browser (`pnpm test:e2e`, `pnpm test:a11y`), no full `pnpm verify`, no K1 or K2 as a whole
  (`isolation/schedule` was run), as asked.
- Two real builds of different versions against each other: simulated by unknown members.
- Rows near the table's 16 KB limit for the rules, where the kept rest could make a save fail.
- A booking by a website visitor or a signed-in user over an unreadable limit, and the clean-up job
  with one: by reading only.
- The editor repair kept out of this track; no live Calendly, calendar or model account.
