# Spec of track TBLK10: the inbox and meetings blocks get settings and stand on the general list

Part 60, order 935. Design: `docs/design/part-60.md` (4.2, 4.3 `settingsHref`, 4.5, 4.8; 5; 9 KB7). Steps `TBLK10S01` to `TBLK10S09`. No migration, no online step. Branch `claude/final-build-tblk10`. Needs: `TBLK4`, `TBLK5`. It may run beside the other conversions.

Words: a *lead* is somebody who wrote to the company. The *thread* is everything said with one lead.

## Where the track starts

- `inboxConversation` (`packages/blocks/src/blocks/inboxConversation/`, about 4,800 lines, one setting `leadId`), `inboxLeads` (three component files, one setting `label`), `meetings` (`label`, `bookingId`; `Upcoming.tsx` holds `HOURS_PATH = '/settings/scheduling'` fixed in code). Shared: `packages/blocks/src/{inbox,meetings}/`.
- The view `inbox.leads` (`TBLK2`). Procedures `inbox.leads.list`, `schedule.bookings.upcoming`, `schedule.book`, `schedule.cancel`. Data members `inbox` and `meetings` of `BlockRuntime` with their polling.
- Suites: `e2e/inbox.spec.ts`, `e2e/a11y/inbox.spec.ts`, `packages/blocks/test/{inbox,inboxConversation,inboxLeads,meetings}`.
- Pages of companies may hold these types: a type is never renamed or dropped.

## Requirements

- **Q60.180 The thread's settings.** `inboxConversation` gets: `show` (switches for header, stage, attachments, templates, state of the AI, booking a meeting), `channels` (only these), `order` (`newest_last`, `newest_first`), `readOnly`. Every default is what is there today; version stays 1.
- **Q60.181 Leads as a list.** `inboxLeads` draws the shared table over `inbox.leads` and gets `columns`, `filters`, `channels`, `pageSize`, `appearance`. What a press on a row does (`open`), marking as read, the focus after going back and the polling stay. The same page can be made with `list` and `source: 'inbox.leads'`.
- **Q60.182 Meetings as a list.** View `schedule.bookings` (coming ones, by day), operations `schedule.book` and `schedule.cancel`; `meetings` draws them with the shared table and gets `days`, `groupByDay`, `showBook`, `showHours`.
- **Q60.183 No fixed address.** The link to the hours comes from `settingsHref('schedule')`; no file in `packages/blocks/src` holds an address of a settings page. A case in `blocks-first` keeps it so.
- **Q60.184 One place for states.** `inbox/States.tsx` uses the table's states; no text is lost.
- **Q60.185 Attack cases.** `viewCases` for `schedule.bookings`; a booking of a lead one may not read; the comparison of Q60.49 for both operations.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KB7 same as before | the suites pass unedited | `pnpm test:e2e e2e/inbox.spec.ts` |
| Stored pages | every fixture and template page with the three types draws the same text as before | `pnpm test packages/blocks/test/inbox packages/blocks/test/meetings` |
| Requests | not more per minute than today with the page open | `pnpm test packages/runtime/test/inbox packages/runtime/test/meetings` |
| KB3 | 0 leaks, 100 % | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing by itself. Whoever builds pages can now choose what the inbox and the meetings show.

## Frozen clauses changed

None.

## Out of scope

New functions of the inbox; the settings pages of channels, AI replies and knowledge (`TUI18`); converting the thread into smaller blocks.

## Decisions taken by default

- `inboxConversation` stays one block: a thread with its reply is one thing. Its line in the allow file says it stays.
- `inboxLeads` and `meetings` stay as types for stored pages, with a line that says so.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TBLK10S01 | Settings of the thread | build | the settings with their cases, builder fields. `pnpm test packages/blocks/test/inboxConversation`, `pnpm test:e2e e2e/inbox.spec.ts` | opus, high | opus, high | Q60.180 |
| TBLK10S02 | Leads on the shared table | build | the block, its settings. `pnpm test packages/blocks/test/inboxLeads`, the same suite | opus, high | opus, high | Q60.181, Q60.184 |
| TBLK10S03 | Bookings as a view | build | `schedule.bookings`, two operations, attack cases. `pnpm test packages/server/test/schedule`, `pnpm kpi:k1 --gate` | opus, high | opus, high (rights) | Q60.182, Q60.185 |
| TBLK10S04 | Meetings on the shared table | build | the block, its settings, the link. `pnpm test packages/blocks/test/meetings` | opus, high | opus, high | Q60.182, Q60.183 |
| TBLK10S05 | The case against fixed addresses | build | `blocks-first`, fixture, allow lines. `pnpm check:selftest` | sonnet, medium | opus, high | Q60.183 |
| TBLK10S06 | Break it | harden | an agent that did not see the work: stored pages of every age, a lead that vanishes, phone, `ar-XB`, keyboard alone. The suites, `pnpm test:a11y` | opus, high | opus, high | all |
| TBLK10S07 | Integration | integrate | gallery pages, `pnpm ai:catalogue`, `pnpm verify`, `pnpm test:e2e e2e/inbox.spec.ts`, `pnpm test:a11y` | opus, medium | opus, high | all |
| TBLK10S08 | Acceptance | accept | `pnpm accept:run --only verify,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict` | sonnet, medium | none | all |
| TBLK10S09 | Documents | docs | `docs/BLOCKS.md`, `docs/BUILD_REPORT.md` | sonnet, medium | sonnet, medium | all |

Order: S01 beside S02; S03, S04, S05; S06 to S09.
