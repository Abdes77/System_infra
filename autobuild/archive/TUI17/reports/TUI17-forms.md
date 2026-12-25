# TUI17: the forms of the inbox and the meetings

Reviewer: an independent Claude session that did not see the work (docs/REQUIREMENTS.md section 12).

Reviewed: `git diff a21ce5961 HEAD` at f3e57d32b with the TUI17 steps in it. Nothing is committed.

Result: four faults, all repaired, each with a test that failed before. The fault this review was
asked for (a new record saved with empty limits over the server's defaults) is in none of these
forms. Three of the four are its relatives, and all three sit in the meeting rules. The fourth was
first left open here and repaired after the coordinator decided how.

## Per form

"Run" = what is sent was captured in a test. "Real server" = also run against the server and its
database. "Read" = by reading only.

| Form or control | New, untouched | Edit, untouched | Server: missing, null, empty |
|---|---|---|---|
| Settings > Scheduling: time zone, hours, lengths, limits (`schedule.settings.set`) | Good. Sends exactly the server's defaults with version 0; equal to a save of `{}`. Run, real server | FAULT 1 and FAULT 2, repaired. Known values, zero limits, a closed day, minutes like 08:07 and the zone are sent as stored. The version goes up by one and the audit names no key. Run, real server | A missing rule takes its default; `maxPerDay` null or missing is "no limit". The contract says both. An empty number is refused, never defaulted. FAULT 4, repaired: a stored limit the server cannot read was "no limit" too. Run, real server |
| "Set up meetings" (`schedule.settings.bind`) | Sends nothing. Run (existing tests) | Leaves the rules alone. Run (existing) | No member to miss |
| Calendly connection | `{connectionId}` of the chosen one. Run (existing) | Disconnect sends nothing and asks first. Run (existing) | `connectionId` is required. Read |
| Booking drawer (`schedule.book`), also from a lead | Good. Only slot, title, name and command id; a field typed and emptied again is left out. The stored booking has no email, phone, place or notes. Run, real server | There is no edit of a booking | Missing optional fields stay empty. Run, real server |
| Cancel a meeting | `{bookingId}`. Run (existing) | - | Read |
| Reply box | Lead, conversation, command id, text; an empty text is not sent. Run | - | Read |
| "Try again" on a failed message, mark read | One id each. Read | - | Read |
| WhatsApp template values | Exactly the template's values; `{}` for one without place holders. An empty value is not sent. Run | - | A missing or empty value is refused unless the template has none. Run (function) |
| AI draft: send, edit, discard | - | Good. "Edit" and "Send" with nothing typed sends the AI's text; the server counts it as no edit and the author stays the AI. Run, real server | A missing text sends the draft as stored; an empty one is refused. Read |
| Conversation state | - | The same value again writes nothing; a change sends only the state and the version. Run (existing) | The state is required. Read |
| Assignee of a conversation and of a lead | - | The same person again writes nothing; a change sends only the assignee. A person who left stays until another is chosen. Run | `userId` is required; null is "nobody", as the contract says. Read |
| AI: take over, give back | `{id}`, or with `until: 'released'`. Run (existing) | - | A missing `until` ends after the set time (24 hours by default), as the contract says. Settings that cannot be read count as 24 hours. Read |
| Page editor: settings of the blocks `meetings`, `inboxConversation`, `inboxLeads` | `meetings` and `inboxLeads` start as `{}`; `inboxConversation` starts with an empty lead id, as the block `detail` does. Read | Nothing is written before an edit (read). FAULT 3 after a setting is emptied, repaired. Run | An empty booking id was "one booking, not found", not "no setting": fault 3 |

Conflicts with somebody else's save: the existing tests cover the rules, the state, both assignees
and the draft, and they passed. Fault 1 closed the one gap (a change of a rule the page does not know).

Not there, though the task names them: a form for several meeting types and one for member settings.
The page has one meeting length for the business. The filters of the lead list save nothing.

## Faults and repairs

1. **A tab older than the server puts defaults over newer rules (medium).** The Scheduling form sent
   only the rules it knows. With a server that has one more rule, an untouched save from an open tab
   let that rule fall back to its default, and somebody else's change of it was not seen as a
   conflict. Now the form carries what it does not know, at the rules and in each span of hours, and
   sends it back; it counts in the comparison of two versions.
   `apps/client/src/views/settings/scheduling/model.ts` (`formOf`, `keyOf`, `spanOf`,
   `copyToWeekdays`, `check`; callers in `scheduling.tsx` and `hours.tsx` need no change).
   Tests: `apps/client/test/scheduling.test.tsx`, `apps/client/test/scheduling-model.test.ts`.
2. **An untouched save makes a fallback permanent (medium).** The server shows a default for a stored
   rule it cannot read. An untouched save then wrote that default: a stored limit of 100 a day became
   "no limit", an unknown zone became UTC, and a rule of a newer server was deleted (after a
   rollback). Now a save leaves such values as stored until that very rule is changed. What is read
   and answered is the same as before. The API refuses such values today, so this needs a newer or
   changed server or data from elsewhere. (For the limit, fault 4 then changed what is shown.)
   `packages/server/src/schedule/settings.ts` (`unreadOf`, used in `setScheduleSettings`; its one
   caller outside tests is `procedures/schedule.ts`). One line in `docs/DECISIONS.md`.
   Test: `packages/server/test/schedule/settings.test.ts`.
3. **An emptied optional id stays as an empty id (low).** In the page editor, a booking id typed and
   removed again was saved as `{value: ''}`: the block then showed one booking that is not found, and
   its list could only be had back by adding the block anew. Now the setting is removed.
   `packages/builder/src/forms/SettingsForm.tsx` (`OperandNode`). This is a shared editor, outside
   the track: it also changes the optional record id of the block `form`, whose edit mode now says
   that the id is missing. Both users of the form (`BlockPanel.tsx`, `puck/config.tsx`) replace the
   settings whole, so the removal holds.
   Test: `packages/builder/test/forms/settings-form.test.tsx`.

4. **A stored daily limit the server cannot read counted as "no limit" (medium, server).** A stored
   0, 2.7 or 100 took the default, which is no limit: the free times, a member's booking and the AI's
   booking all went past it. Now it is read as the nearest allowed limit: above the highest (50) as
   50, below the lowest as 1, a fraction rounded down, and what is no number as 50. Missing and null
   stay "no limit". An untouched save leaves the stored value (fault 2); "no limit" chosen on purpose
   is stored. The API cannot store such a value today, as with fault 2.
   `packages/server/src/schedule/settings.ts` (`nearestDayLimit`, used in `rulesOf`). Every caller
   reads the limit through `readScheduleSettings`, so none needed a change: `procedures/schedule.ts`
   (page, free times, booking), `schedule/booking-callers.ts` (the AI's offers and bookings, by
   `inbox/ai/tools/schedule.ts` and `inbox/ai/reply/meeting.ts`), `schedule/sweep.ts`,
   `schedule/calendly-events.ts`, `schedule/calendars/{busy,sync}.ts`.
   Tests in `packages/server/test`: `schedule/settings.test.ts` (each kind of value, and the
   untouched save), `procedures/schedule.test.ts` (the page's number), `schedule/book.test.ts` (free
   times, and the 51st booking refused), `schedule/booking-callers.test.ts` (the AI refused; before,
   it booked). Helper `storeDayLimit` in `schedule/support.ts`. Same line in `docs/DECISIONS.md`.

Expectations that held a fault: none. Two would have hidden one, as they ignored extra members: the
lead's assignee and the named template values. Both now compare everything that is sent.

Tests added for behaviour that was already right: `booking-drawer`, `conversation-ai`,
`conversation-reply`, `conversation-templates`, `conversation-header` (`packages/runtime/test`),
`procedures/schedule`, `procedures/inbox-ai` and `inbox/whatsapp/templates` (`packages/server/test`).

## What stays open

1. The page does not tell the administrator that a shown value stands in for a stored one the server
   cannot read. For the other rules (a zone, a length) the default is still shown, as an existing
   test says.
2. "Save" with nothing changed still writes a version and an audit row with no key. It does no harm,
   but another open tab then needs one more read.

No frozen contract test was touched, and no repair needed one.

## What I ran

- HEAD and a clean tree before the start; the database identifier of `in.sh` was the expected one.
- Each of the four faults: the new test failing first, then passing (fault 4: five tests).
- Browser tests of `packages/builder`, scheduling, meetings and inbox: 87 files, 1,444 tests, passed.
  `conversation-templates` was changed after that and run alone: 39 passed.
- Server through `in.sh`: `test/schedule`, `procedures/schedule`, `procedures/inbox-ai`: 21 files,
  384 tests, passed. `inbox/whatsapp/templates` after that: 13 passed.
- `pnpm typecheck`: failed once on a cast in a test of mine; passed after it was corrected, and again
  at the end. `pnpm lint` and `pnpm check` (in `in.sh`): passed, once each. After them two test
  files changed, before fault 4.
- After fault 4: `test/schedule`, `procedures/schedule`, `isolation/schedule`, `inbox/ai/tools` and
  `inbox/ai/reply` through `in.sh`: 23 files, 461 tests, passed. Then `pnpm typecheck`, `pnpm lint`
  and `pnpm check` once more: passed, with nothing changed after them but this report. The browser
  tests were not run again: no browser code changed.
- Failures on the way were in my own new tests (a missing helper, a shared workspace, a wrong
  expectation, a value below its limit), not in the product. None was a time limit.
- By mistake I wrote one log file into the folder of `in.sh` instead of a folder of my own. I removed
  that file; the other files there are as they were.

## What I read

- The forms and their models in `apps/client/src/views/settings/scheduling*`,
  `packages/blocks/src/meetings`, `packages/blocks/src/blocks/{meetings,inboxConversation,inboxLeads}`,
  and the data layer `packages/runtime/src/data/{inbox,meetings}`.
- The contracts `schedule` and `inbox`; the server's schedule, inbox, draft, hold, window and template
  code; the migration of the schedule settings; the CRM template's types.
- The page editor's settings form and its two users; the existing tests and stand-ins.
- The reports `TUI17S15a.review.md` and the start of `TUI17S13.review.md`.

## Not checked

- No real browser: no `pnpm test:e2e`, no `pnpm test:a11y`. All forms ran in the simulated one.
- No full `pnpm verify`, no K1, no K2, as asked.
- The visual editor was followed by reading; no test of mine empties a setting in it.
- No live Calendly, WhatsApp or model account.
- An old client against a really newer server was simulated by an unknown member, not by two builds.

## Added by the track session

Repair 3 (`packages/builder/src/forms/SettingsForm.tsx` with its test) is not part of this track: that editor is shared, and the repair also changes what it says for the block `form`. It is kept as a patch in the archive and handed to the chain session.
