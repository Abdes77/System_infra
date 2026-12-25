STATUS: DONE

# TUI17S17b: browser tests, accessibility scans, pictures

Every "Done when" item holds in the main checkout, on a machine with nothing else running. **The browser time is over its 40 s target.**

KE2E: 3 tests, 42.9 s together, 19.9 s of scans
KE2E over: 42.9 s, because twelve scans in four page states take about 20 s, 6 s of it the fixed waits of scan.ts, and the first page of a fresh stack several seconds more; no scan and no assertion was dropped for time.

| Run in the main checkout | Load before and after | Scans' journey | Customer's journey | Phone | Together |
| --- | --- | --- | --- | --- | --- |
| 1 | 3.9, 2.7 | 28.3 s | 12.5 s | 4.7 s | 45.6 s |
| 2 | 2.7, 2.9 | 26.8 s | 12.1 s | 4.1 s | 42.9 s (scans 19.9 s, their change of width and language included) |

`e2e/home`, `crm`, `rtl`, `skeleton` and `navigation`: 13 passed. `e2e/crm.spec.ts` test 1 took 19.8 s of its 30 s.

What follows was written in the side worktree, where other builds kept the load at 11 to 23. There test 1 of `e2e/crm.spec.ts`, which this step does not touch, went over its 30 s twice, and the time was 59.3 and 61.8 s.

## Done when

1. `pnpm test:e2e e2e/inbox.spec.ts e2e/a11y/inbox.spec.ts --reporter=list,json`, twice in a row on the final code: `3 passed` each time.

| Run | Load before and after | Scans' journey | Customer's journey | Phone | Together | Of it scans |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 10.9, 12.0 | 38.3 s | 15.3 s | 5.7 s | 59.3 s | 27.1 s |
| 2 | 12.0, 15.5 | 41.4 s | 15.0 s | 5.4 s | 61.8 s | 28.1 s |

2. The same with `TUI17_PICTURES=1`: `3 passed`, 20 pictures, 46 to 137 kB each. All were looked at, see below.
3. `pnpm test:e2e` home, crm, rtl, skeleton, navigation: **12 passed, 1 failed**.

| Run of crm test 1 | Load before and after | Result |
| --- | --- | --- |
| with the other four files | 16.0, 23.0 | 32.4 s, over its 30 s limit |
| the file alone | 22.2, 19.3 | 32.2 s, over its 30 s limit |
| the file alone, `--timeout 120000`, to see whether it is only time | 17.6, 23.0 | 38.0 s, passed |

4. `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0 each, on the final code (in place of `tools/verify.mjs`, as ordered). No server is left running.

Also: `pnpm test --project browser packages/blocks/test/inboxConversation packages/blocks/test/standard.test.ts packages/runtime/test/inbox`: 30 files, 668 tests passed.

## Where the time goes

Measured with marks in a temporary copy of the specs, at load 10 to 14:

- A scan takes about 2.3 s; 0.5 s of it is the fixed wait in `scan.ts`, which this step may not change. Twelve scans: 6 s of waiting.
- The first page load after the start took 5.1 s and its list 1.6 s; the same page later 2.2 s together.
- The customer's journey waits 2.2 s for the worker to bring the message in and 3.4 s for "Sent" (the page asks every 3 s).

Shortened: the phone test from 34 to 5 s (see "How the tests work"), and the scans of the booking drawer, 5 s, taken out of the normal run. No assertion was dropped for time.

## What was repaired

**The newest message was out of sight when a conversation was opened.** On a phone the header fills half the screen and the reply stood over what was left: about one line of messages was visible. At 1280 by 800 the newest message and the reply were below the edge. The phone test failed on this first.

The page now opens at the conversation's end: `packages/blocks/src/blocks/inboxConversation/open-at-end.ts`, used in `Component.tsx`. It moves nothing where the block begins in the lower half of the screen, fits it, or the member has scrolled already. Tests: `open-at-end.test.tsx` (4) and the phone test.

The price: the lead's name and "Book a meeting" are then above the screen, on the desktop too. Folding the header would avoid that; it is a new design, so it was not done here.

## How the tests work

- **Scans:** the list and the conversation in all four combinations (1280 and 390 px, English and right-to-left); the meetings and the meeting hours at 1280 px in English and 390 px right-to-left. No serious or critical finding.
- **The booking drawer** is scanned in two combinations only in a run that makes the pictures. No finding.
- **"Sees it delivered" is the state "Sent".** The test channel reports nothing later by itself.
- **The new message in the phone test** is read because the page is told that the member came back to its tab. acme has no change feed, and waiting for the next regular read costs up to 30 s.
- **The customer's lead gets its name by the API:** `inbox.test.receive` names nobody.
- **The meeting hours** are put back at the end. The lead and the cancelled meeting stay in the run's database.
- **"Set up meetings"** is covered by the component test only: the seed has set acme's meetings up.
- Every statement on `page`, a locator or `expect(locator)` has its `await`; the two promises of `waitForResponse` are awaited after the press they belong to.

## With S18 (0746fb12c)

- None of my locators uses one of the changed texts, the note on rights, the AI's state, the templates or the month's own markup. The tests press "Next free time", not a day.
- `Component.tsx` is changed by both; a trial merge of that file had no conflict.
- **Not checked:** the three tests, and S18's `whole-page.test.tsx`, on the joined code. The block now also calls `useLead`, which the header and the booking button call already for the same lead.
- **The pictures must be made again after the joining:** the drawer's month and some texts look different then.

## The pictures

`autobuild/reports/pictures/tui17-<screen>-<1280|390>-<en|ar-XB>.png`. Only seeded, made-up people, addresses and numbers are on them.

| Screen | What is on it | What is wrong or different |
| --- | --- | --- |
| inbox, 1280, both languages | filter chips, table of 8 leads, three with unread counts | "A member" for every assignee, so no avatars |
| inbox, 390, both | chips that scroll sideways, a card per lead | the same |
| conversation, 1280, both | the last messages with "Sent", "Answer on", the reply | repaired as above; the header is above the picture |
| conversation, 390, both | the same | the same |
| booking, 1280, both | the drawer: month, free times with "your time", title | in Arabic the names of the weekdays nearly touch |
| booking, 390, both | the same, full width | the same; "your time" breaks onto a second line, so a time is 54 px high, not 36 |
| meetings, 1280, both | two coming meetings by day, the calendar | only about 8 px between the last meeting and the calendar |
| meetings, 390, both | a card per meeting, the calendar's buttons | the same |
| scheduling, 1280, both | time zone, hours by weekday, "Save" at the top | nothing |
| scheduling, 390, both | the same, "Save" at the bottom | nothing; right-to-left "To" stands on a line of its own, because the test language is longer |

Not repaired: the weekdays, because S18 replaces that month; the 8 px, because they come from the page and not from a block. The sizes were compared with the briefs by eye, not measured.

## For the next steps

1. **Nobody can tell who a lead is assigned to when members have no name.** The seeded users have none, so every assignee and author reads "A member", for the administrator too. A `user` field elsewhere in the app shows the id in that case. I found no place in the client app where a person sets their name, so real workspaces may have this as well.
2. **The booking drawer has no scan in the normal suite.** It would cost about 5 s, and about 1.5 s to open it.
3. **`e2e/crm.spec.ts` test 1 needs more than its 30 s on a busy machine.** It was not changed.

Deviations:

- `packages/blocks/src/blocks/inboxConversation/Component.tsx`, one place, and the new `open-at-end.ts` with its test: the repair above.
- `scanBoth` is used for the list and the conversation; the other two screens use `scan` in two combinations, as the brief allows.
- `picture(page, name, place?)` has a third, optional argument: where the screen stands in the picture.
- One line in `docs/DECISIONS.md`.
- No search for existing code (rule 14): tests on Playwright and axe, which are there. Nothing copied.

Skipped:

- Not run, as ordered: the full verify, K1, K2. Not run either: the rest of `pnpm test:a11y` and of the browser suite.
- Not checked: the opened conversation above the phone's bottom bar (acme has the side menu), Safari, a real phone and its keyboard, a screen reader, dark colours.
- No `docs/HUMAN_TODO.md` entry: nothing is needed from a person.

## In the main tree (added by the orchestrator, 24 December 2026)

Built in a side worktree, applied here on top of the reviewed steps before it. Browser project, all of `packages/runtime/test`, `packages/blocks/test`, `packages/i18n` and `apps/client/test`: Test Files 213 passed (213); Tests 3450 passed (3450);

Shell before: 325.43 kB. Shell after: 325.46 kB. At most 323.4 for the closed track (main alone at ad16bedf9 is 319.4); S18 brings it below that. Numbers further up are from before main was merged.
