# TUI17S17b, review: browser tests, accessibility scans, pictures

Reviewer: an independent Claude session that did not see the work (docs/REQUIREMENTS.md section 12).

**Result: every "Done when" item holds on the joined state (S17b and S18), after the repairs below.** `e2e/crm.spec.ts` test 1, for which the build was BLOCKED, was not changed. It passed twice here, in 16.4 s (load 3.6 to 3.8) and 27.9 s (load 4.2). Its limit is 30 s, so a busy machine can still break it.

KE2E: 3 tests, 39.7 s together, 19.1 s of scans
KE2E over: 44.4 s in the run just before, because the time follows the load of the machine; four runs without pictures at load 3 to 5 gave 37.4, 39.7, 40.7 and 44.4 s. S20 should measure on a quiet machine before it writes the KPI down as met or missed.

## Problems found and repaired

| # | How serious | Problem | Repair | Test |
| --- | --- | --- | --- | --- |
| 1 | high | On a desktop, opening a long conversation scrolled the page to its end: the lead's name and "Book a meeting" stood above the screen. | From 768 px on the block is as high as the screen leaves it. The timeline scrolls inside and takes what the header and the reply do not need, at least 12rem. | `e2e/a11y/inbox.spec.ts`: name, state of the AI, newest message and "Send" on the screen at 1280 by 800, page not scrolled |
| 2 | high | On a phone, a lead opened a second time showed its beginning, with the newest message out of sight: it is drawn from what was kept, and the router then puts the page to its top. | `open-at-end.ts` goes to the end again when that happens within a second of opening. | `e2e/inbox.spec.ts` (back, and in again), `open-at-end.test.tsx` |
| 3 | high | The page went to its end only once. The state of the AI is read later and makes the header higher: for Maja Lindqvist the newest message then lay behind the reply on a phone, and at 1280 by 800 the reply was cut off. | It stays at the end while the block grows, until the member touches, scrolls or types. | both files of 2 |
| 4 | medium | The journey passed when a cancelled meeting was only hidden on the screen, and it accepted any assignee but "Nobody". | The server is asked for the state, the assignee and the coming meetings, too. | the journey |
| 5 | medium | The phone test measured the place of a message in two steps; older messages could come in between, and a broken place would have passed. | Scroll and measure in one step. | the phone test |
| 6 | low | Booking drawer (from S18): the colour of today showed behind the corners of the chosen day, days without a free time were made pale twice, and the Arabic names of the weekdays touched. | One class line in `DayChoice.tsx`. | The corners: the journey, but only on a day when the next free time is today. The other two: by the pictures only. |
| 7 | low | 8 px between the last meeting and the calendar. | 16 px, in the block `meetings`. | `e2e/a11y/inbox.spec.ts` |
| 8 | low | The phone pictures of the conversation were placed by the test, not by the app. | The lead is opened anew for each picture. | - |
| 9 | low | A silent `return` in the journey when the lead was missing. | It throws. | - |

Also changed: the two assignees stand side by side where there is room, which gives the messages 48 px more.

## The opened conversation

Tried in a real browser at 1280 by 800, 1920 by 1080, 1280 by 720 and 390 by 844:

- **From the list, by a deep link, browser back, opened again, browser forward:** right in each. Back keeps the list's place. "Again" and "forward" were tried at 390 px only.
- **1280 by 720:** 32 px higher than the screen for a lead with a paused AI; the name stays on the screen.
- **Slot `subject`,** with a stand-in of 120 px put in by hand: the page goes to its end, the name stays on the screen. With 300 px after the member had scrolled, nothing moved.
- **Right to left:** right. **Focus:** not moved by the scroll. **`prefers-reduced-motion`:** by reading only; the jump has no animation.
- **The price:** a short conversation has an empty part under its messages on a high screen.
- **On a phone the name is still above the screen.** The header alone is up to 380 px high there, so name, newest message and reply cannot stand together without a folded header, which is a new design.

## Time

| Run | Load before and after | Scans' journey | Customer | Phone | Together | Of it scans |
| --- | --- | --- | --- | --- | --- | --- |
| as built | not noted, 12.0 | 38.7 s | 13.3 s | 4.5 s | 56.5 s | not measured |
| reviewed | 3.6, 2.9 | 27.0 s | 9.3 s | 4.4 s | 40.7 s | 19.6 s |
| reviewed | 2.9, 2.7 | 24.4 s | 9.0 s | 4.0 s | 37.4 s | 17.7 s |
| final code | 3.7, 4.7 | 29.7 s | 9.9 s | 4.9 s | 44.4 s | 20.6 s |
| final code | 4.7, 5.2 | 25.8 s | 9.1 s | 4.8 s | 39.7 s | 19.1 s |

- The as-built run and the others were at different loads, so the difference is mostly the machine, not my changes. While other work ran (load 16 to 22) the reviewed code took 62.5 and 71.5 s.
- **Shortened:** "Sent" is looked at after the other work on the page, the configuration is read once, and the wait for the worker asks every 0.2 s.
- **What is left:** 12 scans of about 1.6 s, 0.5 s of each the fixed wait in `scan.ts`, and the first page of a fresh stack, about 4 s.
- **Not shortened:** the list and the conversation stay in all four combinations, meetings and hours in two. I did not find the text of orders 112 and 114 on scans on the board; the brief's words were used.

## The three specs

Every statement on `page`, a locator or `expect(locator)` has its `await` (read, and searched for). No fixed wait but that of `scan.ts`. Each finds or makes its own data. The scans' journey asserts no text of the newest message, because the phone test adds one to the same lead.

Faults planted, one at a time per test, and taken out again:

| Fault | Caught by |
| --- | --- |
| another state is sent than the chosen one | customer's journey |
| a cancel that never reaches the server | customer's journey (only since 4) |
| no names in the seed | customer's journey as it was then; now the scans' journey asserts "Marcus Feld", that one not planted again |
| text too pale on Meetings | scan |
| the timeline as high as before | scans' journey |
| older messages do not keep the place | phone test |
| the page stays at the top on the second opening | phone test |

Two planted changes were **not** caught, and both left the screen right: without the scroll listener the size observer does the same work, and without the block's full height everything still fits at 1280 by 800.

## Names

A name comes from the sign-in library's user (`listTenantMembers`, read by `people.list`). `sales`, `viewer` and `sales2` of acme have made-up names now, set by the `updateUser` the seed already called.

**The administrator of acme has none.** With one, `e2e/rtl.spec.ts` failed: it takes the owner's name in a list for a text that was not translated. That spec is frozen for this step, so the name was taken back and not the test changed. Two leads and one meeting of the pictures therefore still show "A member" or nobody.

## Pictures

The 20 old ones and the 20 new ones were looked at; the new ones are at most 115 kB. Only made-up people, example.com addresses and numbers from the ranges the seed's comment gives as kept for fiction. Nothing wrong is left on them that I saw, but "your time" on a second line in the phone's drawer, as the builder says. Sizes were compared by eye.

## Files changed

- `packages/blocks` (S19 may touch these): `src/blocks/inboxConversation/{Component,Header,Timeline}.tsx`, `open-at-end.ts`, `src/blocks/meetings/Component.tsx`, `src/meetings/DayChoice.tsx`, `test/inboxConversation/open-at-end.test.tsx`
- `e2e/inbox.spec.ts`, `e2e/a11y/inbox.spec.ts`, `e2e/inbox-session.ts`, `e2e/README.md` (the names)
- `tools/seed/index.mjs`, `docs/DECISIONS.md` (one line), 16 of the 20 pictures (the four of the meeting hours came out the same)

No frozen contract file was changed. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## For other steps

1. **A person cannot set their own name.** `POST /update-user` is on the list of closed addresses in the client's and the staff's sign-in, and I found no screen for it. Names come only from outside, such as SCIM. Whoever signed up by email is "A member" to colleagues.
2. **`e2e/rtl.spec.ts`:** `tenantTexts` should also read `people.list`; names are tenant data. Then acme's administrator can have a name in `PEOPLE`.
3. **The booking drawer has no scan in the normal suite,** only in a run with pictures.
4. **`scan.ts`** waits 0.5 s before every scan, in every suite.

## What was run

All with `in.sh` where a database, server or browser was used.

- `pnpm test:e2e e2e/inbox.spec.ts e2e/a11y/inbox.spec.ts --trace off`: final code twice, 3 passed each; earlier versions 7 times, all passed; the build as it was once, passed; 4 runs with planted faults
- the same with `TUI17_PICTURES=1`: 3 passed, 20 pictures (final code)
- `pnpm test:e2e` home, crm, rtl, skeleton, navigation: 13 passed (final code). The run before, with a name for the administrator, had 1 failure in `rtl.spec.ts`, see "Names"
- members, signin, picker, admin/tenants: all passed, with four names instead of three; not run again after
- `pnpm exec vitest run --project browser packages/blocks/test packages/runtime/test/inbox packages/runtime/test/meetings`: 98 files, 1,501 tests passed
- `pnpm exec vitest run tools/seed`: 8 files, 45 tests passed
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0 each
- own scripts in a temporary folder that opened leads in Chromium and measured where things stand

No server of mine is left running.

**Not checked:** the full verify, K1, K2; the rest of `pnpm test:a11y` and of the browser suite with the new names; Safari, a real phone and its keyboard, a real screen reader, dark colours; the conversation above a bottom bar; a lead with several conversations in a real browser.

## What was read

- The brief and the builder's report; the briefs S07, S08, S09; `autobuild/SPEC.md` (parts on the conversation, QU17.25 to 28, KE2E); the list of the mock-ups, not the boards themselves
- `e2e/`: the four files of the step, `helpers.ts`, `a11y/scan.ts`, `rtl.spec.ts` (first part), `README.md`; `playwright.config.ts`, `.env.e2e`
- `tools/seed/index.mjs` (parts), `inbox-demo.mjs`, `inbox-demo-data.mjs` (part), `inbox-demo.test.ts` (part), `tools/dev/stack.mjs`
- `packages/blocks/src/blocks/inboxConversation/{Component,Header,Timeline,ReplyBox,PersonChoice,AiState}.tsx`, `open-at-end.ts`, `scroll.ts`, `ConversationState.tsx` (part); `blocks/meetings/{Component,Upcoming,CancelDialog}.tsx` (parts); `meetings/DayChoice.tsx`; `packages/ui/src/components/ui/calendar.tsx`
- `packages/server/src/notifications/people.ts`, `procedures/{people,me}.ts`, `auth/allow-list.ts` (part); `apps/client/src/views/shell.tsx` (first part); parts of the contracts `inbox.ts` and `schedule.ts`; the CRM template's pages
