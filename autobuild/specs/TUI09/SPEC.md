# Spec of track TUI09: everyday work on customers

Part 59, branch `claude/final-build-tui09`. Binding above this file: `autobuild/specs/TUI09/ORDERS.md`,
`docs/REQUIREMENTS.md` (4.1, 21, 23), `CLAUDE.md`. The mock-ups (`autobuild/designs/vanyre/mockups/`: 24
`BlockDetail`, 25 `BlockForm`, 23 `BlockCalendar`, 13 `ShellDesktop`, 05 `LeadsDesktop`, 19 `ShellMobile`)
win over the older designs (`docs/design/part-07.md` 4.5, `docs/design/part-10.md` 4.2 and 4.5), except
where they are illustration only (`BRIEF.md`: sample data, AI cards).

## What people get

A sales person opens a deal, a contact or a company and sees what happened: comments, calls, meetings,
e-mails and field changes in one timeline. They write a comment, mention a colleague, log a call in a
drawer, make a quote with lines and a total, print it, and see their tasks and meetings in a calendar.

Rule 16 as it stands in `autobuild/RULES.md` holds: this track builds its screens.

**Order of building.** TUI05 builds on the commit that ends our changes of `blocks/form/Component.tsx` and `blocks/detail/Component.tsx`,
and TUI06 (chain C) adds the converted amount beside a money value in `blocks/detail/Component.tsx`. So every step that changes one of the two files comes first:
the look of the form and of the detail (TUI09S01, S02), then the added settings (S03, S04). TUI09S04 is the last of them and says in its report where a field row is drawn in the form and where the value inside `<dd>` is drawn in the detail. No later step touches the two files, except the
closing merge ("The shell"), and the versions of `form` and `detail` stay 1. Then the look of the calendar (S05), the timeline (S06 to
S11), the print button (S12), the CRM pages (S13 to S16), hardening with the whole browser suites (S17), acceptance (S18), documents (S19). In the files of `form` and `detail` the
diff stays as small as the look allows: nothing is renamed or reformatted, new code goes into new files, the one thing moved is the buttons of the detail (`detail/Actions.tsx`), and the `FieldValue` of a money
value keeps its own markup and its place, with room beside it for a second amount.

## What stands in main and is reused

| Part | Where |
| --- | --- |
| `useTimeline` (read, `post`, `edit`, `remove`, optimistic), `usePeople`, `usePeopleNames`, `usePrint`, `useRecords`, `useRecord`, `useAction` | `packages/blocks/src/hooks.ts`, wired in `packages/runtime/src/data/` |
| `mergeTimeline(feeds)`: an entry shows only down to the newest "oldest loaded" time of a feed with more | `packages/blocks/src/timeline-merge.ts` |
| Procedures `comments.list/create/edit/remove` (key `records.comments`) | `packages/api-contract/src/contract/comments.ts` |
| Procedure `records.history` (key `records.history`) | `packages/api-contract/src/contract/records.ts` |
| Procedures `print.templates/render/outputGet/outputDownload` (key `print.templates`; the outputs `core`), `people.list` | `packages/api-contract/src/contract/print.ts`, `people.ts` |
| Procedures `records.list/get/labels/totals/create/update/remove` | `packages/api-contract/src/contract/records.ts` |
| Blocks `calendar` (three views, keyboard, move, `open`, `create`), `list`, `form` with `defaults`, `detail`, `tabs`, `text` | `packages/blocks/src/blocks/` |
| Record types `quote`, `quote_line`, `interaction`, their role rules, demo data, print page `quote_print` | `templates/crm/objects/` |
| Drawer, page and address handling, the thirty-second refetch | `packages/runtime/src/render/`, `src/data/` |

**Missing in main and built here:** the hook `useRecordHistory` (only the server procedure exists); the
blocks `timeline` and `print.button`; any way to remove a record from a page (no block calls
`removeRecord`); a form that takes values from another record; every CRM page of quotes, interactions and
the calendar. **No server procedure is missing.**

## Requirements

### Data and timeline block

- **QU09.1 History hook.** `@erp/blocks` exports `useRecordHistory(typeId, id | null): HistoryState | null` and the
  types `HistoryState { entries, isLoading, error, hasMore, loadMore(), refetch() }` and `HistoryEntry` (the shape of
  `historyEntrySchema`). It is null when the runtime offers no history, which is when the tenant lacks
  `records.history` or the client lacks `records.history`. `packages/runtime` reads `records.history` in pages of
  25 under a key that begins with the record type's key (a save or a refetch of the type refreshes it), has six
  members (so the device copy never stores it: `shapeOf` of `device/persist.ts` takes five) and is asked only
  with an id. Optional member of `BlockRuntime`; no frozen file changes. A type check fails when the block's
  type and the contract's drift apart (as `TIMELINE_ENTRY_MATCHES_CONTRACT`).
- **QU09.2 Block `timeline`, reading.** Type `timeline`, feature `records.comments`, version 1. Settings `{ typeId,
  recordId (operand), title?, comments = true, changes = true, events = true, compose = true, pageSize 5 to 50 = 25 }`.
  It merges comments and events (`useTimeline`) with field changes (`useRecordHistory`) by `mergeTimeline`, newest
  first, as an ordered list. Look: mock-up 24, "Latest activity": a white card (border, radius of the token),
  heading 16 px bold, entries with a small round steel dot, 14 px text, 12 px muted time; the time is the date and time as the mock-up
  shows it ("15 Dec 2026, 10:12"), by `Intl.DateTimeFormat` in the page's language and the browser's zone, in `<time datetime>`. A comment shows author, body, "edited", and its replies
  under it; a deleted one with replies shows "This comment was deleted". A change shows who changed which field,
  old and new value through `FieldValue`; long text only "changed Notes"; an unknown field is left out; an entry
  left without a field says "changed the record". Actor: a member's name, "Support" for staff, "The system".
  A body is plain text: line breaks kept, `https://` addresses as links (`rel="noopener noreferrer nofollow"`,
  new tab), a mention as `@Name` in bold; never HTML or Markdown.
- **QU09.3 Its states.** Loading: skeleton lines with `role="status"`. Empty: "Nothing has happened yet." Error: message
  with `role="alert"` and "Try again" (`refetch`). One failed feed (history) does not hide the other: a line says
  that part could not be loaded, with "Try again" for that part alone. No record chosen, type or record not visible: the short notices `detail` uses. No feature key: the
  block does not appear (the `BlockBoundary` rule). At first at most `pageSize` merged entries show (so "Latest activity"
  with 5 is short although the history is read by 25). "Load more" shows the next `pageSize`; when fewer are merged it calls `loadMore` of the one feed that
  `mergeTimeline` names in `next`, and of no other. The button is gone when nothing is hidden and `next` is null.
- **QU09.4 Writing.** With `compose` a text area with the label "Write a comment", the button "Comment" and
  Ctrl or Cmd with Enter. Empty or only spaces: the button is off. Over 10,000 characters (code points): a message and
  the button off. A refused write keeps the text and says why from the catalog (`empty`, `too_long`,
  `too_many_mentions`, `invalid_parent`, FORBIDDEN "You cannot comment here", offline or other "could not be saved"). Never
  offered from a right the screen worked out itself: the server's answer decides.
- **QU09.5 Mentions.** Typing `@` at a word start opens a list of members (`usePeople`, at most ten) under the caret's line: a
  combobox (`aria-expanded`, `aria-controls`, `aria-activedescendant`, `role="listbox"`); arrow keys, Enter or Tab choose,
  Escape closes and keeps the text. The text shows `@Name`; what is sent holds `@[<user id>]`. A mention that is edited
  becomes plain text. Twenty different people at most. A pure file holds the conversion both ways.
- **QU09.6 Reply, edit, delete.** Every top-level comment has "Reply" (one level, no reply to a reply). Own comments
  (`mine`) have "Edit" and "Delete" in a menu; delete asks in a dialog. After a delete the focus goes to the next
  entry, after closing an editor back to its opener. `NOT_FOUND` on a write: "This comment no longer exists" and a refetch.
- **QU09.7 Related records and logging.** Version 2 of the block adds `related?: { typeId, fieldId, dateFieldId, titleFieldId?
  }[]` (at most 5) and `add?: { label, typeId, value? }[]` (at most 5), with the events `openRelated { id, typeId }` and `add
  { typeId, value }`; `migrate` from 1 adds nothing. Each source reads `useRecords({ typeId, filter: fieldId = record id,
  sort: dateFieldId desc, limit: pageSize })`, joins the merge as a feed `{ name, page: { entries, hasMore } }` whose entries have the date as `at`, and an entry shows the value of `titleFieldId` (else the type's
  name), the record's label as a button, and the date. A future date shows (a planned meeting) and sorts by its date. A
  source whose type or field the user cannot see is left out. An `add` button shows only when
  the resolved type says the user may create. A hidden `titleFieldId`
  takes the source away (the general rule of `packages/config/src/resolve.ts`, which this track does not change).
- **QU09.8 Screens and suites of the block.** A gallery page `timeline.json`; the tenant `gallery` gets `records.comments`,
  `records.history` and `notifications.inbox` by override in `tools/seed/index.mjs` (without the last no mention tells anybody: `packages/config/src/features.ts`); a mention made in the browser reaches the member's `notifications.list`;
  that a member without read right gets none is proven on the server (`packages/server/test/isolation/comments.test.ts`, "T07C attack 4"); `e2e/a11y/timeline.spec.ts`, a journey with its scans
  (desktop and 390 px, English and the right-to-left test language).

### Shared parts the CRM pages need

- **QU09.9 Form.** Look of mock-up 25: "Fields marked * are required." when a required field shows, the footer at the end side (Cancel outline, Save
  primary, 36 px), pairs of fields in two columns from 480 px of container width (one below). Additive setting `copyFrom?: { typeId, recordId (operand), fields: { from, to }[] }[]` (at most 3): a create form reads
  that record and starts the listed fields with its values. Precedence of the starting value of a field, highest first: what the person typed, a value
  copied by `copyFrom`, a value of `defaults`, the formula default of the type (TUI05 builds that one). A hidden or empty source gives nothing. Saving waits for the read (the button is off and says "Loading…"); a failed read
  gives nothing and does not block the form.
- **QU09.10 Detail.** Look of mock-up 24: each section a white card with its title 16 px bold, label 13 px muted **above** the value 14 px semibold, a grid of columns of at least
  200 px; a `choice` value is the existing `Badge` (`secondary`), here and in `list`, nowhere else. Additive setting `showDelete?: boolean`: a button "Delete" for a user whose resolved type allows deleting; a dialog names the record; it
  calls `removeRecord` with the version shown. The runtime takes the row out of its cache before the server answers, so the block itself (not the
  part that draws the row) holds the last row, the dialog and the state (deleting, refused, deleted): no "not found" while it runs, and after a refusal or a lost connection the dialog is still open with its text.
  `CONFLICT` with the reason `referenced`: "Other records still point at this one, so it cannot be deleted."; any other `CONFLICT`: the record changed, and it is read again. Event `deleted` with
  the last plain values. With no action bound the block says "Deleted." (`role="status"`).
- **QU09.11 Tabs.** Additive `feature?` per tab: a tab is offered only when the tenant has that key, so no tab
  opens on nothing. The two-pixel primary underline of mock-up 24 stands already; on a phone the row of tabs scrolls inside itself.
- **QU09.12 Print button.** Block `print.button`, feature `print.templates`, version 1, settings `{ typeId, recordId, templatePageId?, label? }`
  exactly as `docs/design/part-10.md` 4.2 says (row 71 of `UI_DEFERRED.md`, the first cut's TUI10 step 3; "My files" stays TUI10's). No
  template: nothing shows. One, or `templatePageId`: a button ("Download PDF"). Several: a menu of their titles. A press calls
  `render`, a dialog shows the state (`role="status"`: waiting, being made, ready) by `useOutput`, `done` downloads by `download` and closes;
  the notices show as text; an error shows the text of `print:error.<code>` with "Try again". Closing the dialog leaves the file to be made.

- **QU09.25 Calendar look, mock-up 23.** In the toolbar at the start side Previous, Today and Next (36 px; Previous and Next are icon buttons that keep their
  words as hidden text, mirrored right to left), then the month 18 px bold; at the end side Month, Week and Agenda as one segmented control on the muted colour, then "Download PDF"; the grid in a white card, a head
  row of short weekday names 12 px bold, cells of at least 104 px, today's number in a filled primary circle, entries on the secondary colour. Behaviour, `data-slot`s and roles stay; `e2e/blocks-calendar.spec.ts` stays unchanged.
- **QU09.26 List.** Additive `createLabel?` (language map) for the button that makes a record; without it "New record", so saved pages stay as they are. The buttons of the
  toolbar are 36 px high.

### CRM pages (`templates/crm` only)

- **QU09.13 Interactions.** Pages `interaction_new`, `interaction_detail`, `interaction_form` (drawers). `interaction_new` has the parameters
  `company`, `contact`, `deal` (id), `date`, `kind` (text) and four forms of which `visibleWhen` shows one: opened from a deal, a contact, a
  company, or nothing (calendar). Each presets the kind and its record; the first three start at `now`, the calendar's at `page.date`. The deal's
  form copies company and contact from the deal, the contact's the company. Saving or Cancel opens the record it came from again; the calendar's opens `interaction_detail` and, on Cancel, the calendar.
  The event `cancelled` has no payload, so no `cancelled` action of the template reads `{ "field": … }`: it takes the page's own parameter. The five existing forms (`company_form`, `contact_form`, `deal_form`, `task_form`, `note_form`), whose
  Cancel opens an empty drawer today, are repaired with it.
- **QU09.14 Timeline on company, contact and deal.** Details tab: under the detail a compact timeline titled "Latest activity"
  (`pageSize` 5, `compose` false) with "Log a call", "Log a meeting", "Log an e-mail" (`add`). New tab "Activity" (feature
  `records.comments`) with the full timeline. Both have `related` = `interaction` by its reference, `happened_at` and `kind`; `openRelated`
  opens `interaction_detail`.
- **QU09.15 Quotes: list and page.** Navigation "Quotes" under "Sales" after Contacts. `quote_list`: number, company, deal, status, valid until, total; newest
  first; "New quote" (`createLabel`) opens `quote_new`; a row opens the full page `quote_detail` (parameter `item`), tabs "Details" (the detail with "Edit" and
  "Delete", the print button for `quote_print`, the lines, the compact "Latest activity") and "Activity" (the timeline with changes and comments). `quote_form`, `quote_new` are drawers; `quote_new` presets status `draft`.
- **QU09.16 Quote lines.** List by `position` with product, quantity, unit price, discount, amount and the sum of the amounts (at once right, from the server);
  "Add line" (`createLabel`) opens `quote_line_new` (parameter `quote`); drawers `quote_line_detail` (with "Delete") and `quote_line_form` (parameters `item` and `quote`); each returns to the quote page, Cancel too. The stored `total` of the
  quote is written by the job of part 7: the page shows it after its next refetch (at most 35 s) or a reload. The viewer sees neither prices nor amounts nor total.
- **QU09.17 "New quote" on a deal.** The deal page gets the tab "Quotes": its quotes, a row opens the quote page, "New quote" opens `quote_new` with `deal`; the form
  copies company and contact from the deal.
- **QU09.18 Calendar.** Navigation "Calendar" under "Sales" after Quotes; page `calendar` with the page member `feature: calendar.view`, so it and its
  menu entry are absent without the key. Sources: tasks by `due`; interactions with `kind = meeting` by `happened_at` to `ends_at`, coloured by none. A
  click opens the drawer `calendar_entry` (parameters `item`, `type`; one of two details by `visibleWhen`); an empty day or hour opens `interaction_new` with the time and kind `meeting`.
- **QU09.19 Template soundness.** `parseConfigDoc` and `stackIssues` stay clean; a tenant on the version before this track gets an upgrade with additions
  and the changed pages and no conflict (`packages/server-admin/test/crm-upgrade.test.ts` carries the new expected list); the exact navigation test of
  `packages/config/test/templates/templates.test.ts` gains the two entries; `pnpm seed` stays repeatable; `acme` gets the five keys by override, `globex` none.

### Whole track

- **QU09.20 Phone, keyboard, screen reader, language.** At 390 px: no sideways scroll of the page, controls at least 36 px high, drawers full
  width, lists scroll inside themselves. All of it by keyboard with visible focus. All texts in `packages/i18n/locales/en.json` (`records:timeline.*`,
  `records:printButton.*`, `records:form.*`, `records:detail.*`, `records:tabs.*`, `builder.pages.block.*`), test language regenerated; template texts are language maps.
- **QU09.21 Suites of the CRM pages.** Journeys that walk several pages and scan each surface as they pass it, in one file that both `test:e2e` and `test:a11y` run: `e2e/a11y/crm-depth.spec.ts`. They prove among others a meeting made from an empty day of the calendar and moved by keyboard, and number and total of the quote in its PDF, and they scan every new page
  (`quote_list`, `quote_detail`, `calendar`, a deal with "Latest activity") and drawer (`interaction_new`, `interaction_detail`, `interaction_form`, `quote_new`, `quote_form`, `quote_line_new`, `quote_line_detail`, `quote_line_form`, `calendar_entry`), the delete
  dialog and the print dialog. The timeline, the quote page and the calendar in all four combinations of width (desktop, 390 px) and language (English, right-to-left test language); every other surface at desktop width in English and at 390 px in the test language. What needs no browser (rights, hidden money, every Cancel, keys off) is proven in component and template tests. Existing suites unchanged and green.
- **QU09.22 Hardening.** Rights and hidden fields through every new way (viewer, sales on another's record, no key, address typed by hand, hostile text in a
  comment, a record deleted meanwhile, a lost connection), proven by tests. Then the first whole run of `test:e2e` and `test:a11y`, in this step because it may still repair.
- **QU09.23 Acceptance.** Suites, KPIs, pictures of every screen in its main states at 1440 and 390 px.
- **QU09.24 Documents.** `docs/BLOCKS.md`, `ARCHITECTURE.md`, `HOWTO.md` (the line that related records in the timeline are not built), `RUNBOOK.md`, `HUMAN_TODO.md`, `BUILD_REPORT.md`, `DECISIONS.md`.

## Screens at a glance

| Screen | Reads and writes | Loading / empty / error / no permission | Phone | Tests |
| --- | --- | --- | --- | --- |
| Timeline (QU09.2 to 7) | `useTimeline` → `comments.*`; `useRecordHistory` → `records.history`; `usePeople`, `usePeopleNames` → `people.list`; `useRecords` → `records.list` | QU09.3; a refused write QU09.4 | one column, the menu of a comment reachable by touch | `packages/blocks/test/timeline/`, `e2e/a11y/timeline.spec.ts` |
| Log a call, meeting, e-mail (QU09.13, 14) | `form` → `records.create`, `records.get`, `records.labels` | the form's own; without the create right `form.notAllowed` | drawer full width, one column | `e2e/a11y/crm-depth.spec.ts`, template tests |
| Quotes list, quote page (QU09.15 to 17) | `list`, `detail`, `form` → `records.list/get/totals/create/update/remove`; `usePrint` → `print.templates/render/outputGet/outputDownload` | the blocks' own; the viewer has no New, Edit, Delete and no money | details, lines, timeline under each other | the same |
| Calendar (QU09.18) | `calendar` → `records.list`, `records.update` (move) | the block's own; no key: no page and no menu entry; a refused move says so | agenda view fits; month scrolls inside itself | the same |
| Form, detail, list, calendar (QU09.9, 10, 25, 26) | as today, `removeRecord` → `records.remove` | as today; the delete dialog says why it was refused | one column below 480 px; controls 36 px | the blocks' own tests, `e2e/blocks-form.spec.ts`, `blocks-calendar.spec.ts`, `crm.spec.ts` unchanged |
| Print button (QU09.12) | as above | no template: absent; errors in the dialog | dialog full width | `packages/blocks/test/print-button/` |

## KPIs

| Id | What | Target | Measurement |
| --- | --- | --- | --- |
| K6 | First load and navigation (`pnpm kpi:k6 --gate`) | navigation p95 ≤ 150 ms, shell ≤ 350 kB; at most 4 kB above the reading at the start (319.73 kB) | acceptance step; quick look in the integrate steps |
| K7 | CRM template (`pnpm kpi:k7 --gate`) | 100 % | TUI09S13 to S15, acceptance |
| K1, K2 | Isolation, permission matrix | 0 leaks, 100 % | acceptance; K1 may run over its 240 s (ORDERS: note, go on) |
| KU9a | Browser time this track adds to `pnpm test:e2e` (its a11y specs run there too) | ≤ 60 s together, one worker, wall time from the first test to the last; whole suite ≤ 2,250 s of 2,400 | `tui09-checks.mjs journeys` runs and measures them in the gates of TUI09S11, S16 and S17; the figure in each of these reports; hardening, acceptance |
| KU9b | `pnpm test:a11y` | ≤ 475 s of 600 (371.5 s at the start) | hardening, acceptance |
| KU9c | Log a call from an open deal | done in three acts (open, subject, Save) and visible in "Latest activity" without a reload | the first journey of `e2e/a11y/crm-depth.spec.ts` counts them |

**Room for the browser tests.** `docs/acceptance/suites.json`: `test:e2e` took 2,103.1 s of 2,400 s, `test:a11y` 371.5 of 600 s. The sum of all
suite limits is 16,195 of 16,200 s, so this track adds **no suite entry** and changes no number of `tools/accept/suites.json` except that acceptance raises
`minPassed` with `--floor --raise`. All its browser tests together take at most **60 s** of wall time (board order 112) with one worker: `e2e/a11y/timeline.spec.ts` ≤ 15 s and `e2e/a11y/crm-depth.spec.ts` ≤ 45 s. They stand under `e2e/a11y/`, so `test:e2e` and
`test:a11y` both run them and no page is walked twice for the two purposes: 2,103.1 + 60 = 2,163.1 s and 371.5 + 60 = 431.5 s.
Measured on this machine on 23 December 2026 (acme, four pages): one surface scanned four times (desktop and 390 px, English and the test language) takes 2.6 to 4.2 s with `findings` of `e2e/a11y/scan.ts` and a wait for running animations in place of its fixed 500 ms; opening a page 1.3 to 2 s; a
sign-in 0.4 s. All four everywhere would cost about 50 s, so only three surfaces get all four; the rest two. They make their data through the API, sign in once per file and wait for no thirty-second refetch.

## Decisions taken by default

- The timeline stands as "Latest activity" under the details and in full in a tab "Activity", as mock-up 24 has both.
- The three "Log …" buttons belong to the timeline (`add`), not to the `button` block: the type's create right and the feature key decide on them in one place.
- No main button of a page is built: see "The shell". The create button of a list is `list/CreateButton.tsx`, the buttons of a detail `detail/Actions.tsx`.
- A comment offers edit and delete only to its author; an administrator's right to remove others' comments (the server has it, grant `customize`) shows nowhere, since the entry does not carry it. Told to the chain session.
- Timeline and `print.button` have no `print`: the print context holds no comments. Design 4.5's "prints the loaded entries" is dropped.
- Version 1 and 2 of `timeline` ship together; version 2 exists because the design fixed the settings of version 1.
- `related[].limit` of the design is the block's `pageSize`; `titleFieldId` stands where the type's name would.
- One interaction page with forms by origin, not a new action "close": the seven actions stay.
- The browser tests of rows 42 and 81 of `UI_DEFERRED.md` (`timeline.spec.ts`, `crm-depth.spec.ts`) are one file each under `e2e/a11y/`, not a pair: one walk serves the work and the scans within 60 s.
- `cancelled` keeps no payload: the page's parameter says where Cancel leads. Changing the block's event would touch every stored page.
- Every choice value has the same badge (`secondary`): which value is good or bad is known to no setting, and a colour for it is not invented here.
- After deleting an interaction the drawer says "Deleted." and the person closes it; its origin is not known there.
- No line in `packages/config/src/solo-settings.ts` for `titleFieldId`: that file decides what a role without a field still sees, so the strict general rule stands.
- The quote opens as a full page, everything else as a drawer.
- The new look of `form` and `detail` is changed once, here, for every page (TUI04, TUI07 and others follow the same mock-ups 24 and 25).
- The record's label as title, the breadcrumb and the status badge of mock-up 24 are the shell's page header (TUI01 builds them): not built here.
- `acme` gets `records.comments`, `records.history`, `calendar.view`, `print.templates`, `notifications.inbox` in the seed, `gallery` the first two and the last; no plan gets a key (the owner's price table decides).

## Not covered, or not in this track

- `docs/REQUIREMENTS.md` 21 (a user arranges their own page): nothing here; the new blocks are ordinary nodes, so TS/TUI tracks of part 47 reach them.
- 23, "a module that is not in the plan shows with a lock": without the key the Calendar entry is absent, as the resolver does today; the lock is the shell's (`soldApart`).
- 23, Today page: not here.
- "My files", attaching a file, print block screens: TUI10. "Create invoice" on a quote: TUI12. The booking calendar: TUI17.
- T03's put-off screens (a history block, a related-records block, file attachments, choosing per field in a conflict; T03S23, S25, S26) are in no row of
  `UI_DEFERRED.md` and in no track of the first cut. Not built here; told to the chain session.
- Sending a quote by e-mail; a comment with files; reactions; live arrival of others' comments faster than the refetch.

## The shell: what stands, what is planned, what we do at the closing merge

We build against today's shell and never touch `apps/client/src/shell.tsx`, the navigation or the tokens. TUI01 (chain A) plans, names may move until it lands:

- `registerShellEntries({ key, place, labelKey, opens, feature, right, order, icon })` in a module's own file under `packages/server/src/procedures/`; `number` is a count at a menu item, `soldApart` a
  lock; pages with an address of their own are files in `apps/client/src/screens/`.
- `MainAction` of `@erp/ui`: a page's main button, which a block may fill (desktop: at the end of the title row; phone: above the bottom bar). `PageAction`: further buttons such as "Download PDF".
- A record's page gets the record's label as title, a breadcrumb and a status badge (the first choice field with the key `status`, `stage` or `state`); a drawer keeps the page's title. We build no such header.
- The phone's "More" reaches Quotes and Calendar inside Sales.

**One place each, so that the change is one line.**

| What | The one place |
| --- | --- |
| Menu entries "Quotes" and "Calendar" | the items `nav_quotes` and `nav_calendar` of `templates/crm/objects/navigation.json`; no code names them (no CRM word outside `templates/crm`), so nothing is registered |
| The button that makes a record ("New quote", "Add line") | `packages/blocks/src/blocks/list/CreateButton.tsx` |
| "Edit", "Delete" and the page's "Download PDF" of a record | `packages/blocks/src/blocks/detail/Actions.tsx` |
| "Save" and "Cancel" | the footer of `packages/blocks/src/blocks/form/Component.tsx` |
| "Log a call", "Log a meeting", "Log an e-mail" | `packages/blocks/src/blocks/timeline/AddButtons.tsx` |
| "Download PDF" of a print template | the trigger in `packages/blocks/src/blocks/print.button/Component.tsx` |

**Note for the closing merge, no step waits for it.** This is the one later change of the two files. When TUI01's part A is in main at that moment, the session that merges main puts `MainAction` ("Edit") and `PageAction` ("Delete", "Download PDF") into `detail/Actions.tsx` and `MainAction` ("Save") into the
form's footer on a page of its own, never in a drawer; runs the blocks' tests, `e2e/a11y/crm-depth.spec.ts` again; and has the change reviewed as any other. When it is not, the buttons stay inside their blocks and the pull request says so.

## For the chain session (ready to send)

> TUI09. Nothing blocks us; we build against today's shell.
> 1. We change the look of the blocks `form`, `detail` and `calendar` (mock-ups 25, 24, 23) first and small, show a choice as a badge in detail and list, and add `copyFrom`, `showDelete`, `createLabel` and a tab's `feature`; other tracks please do not restyle them. The money value of a detail keeps its markup, with room beside it (TUI06).
> 2. We build `print.button` as TUI10 step 3 describes it, unless `claude/final-build-tui10` holds it when TUI09S12 starts; TUI10 keeps its other steps.
> 3. Keys to put into a plan before customers see this: `records.comments`, `records.history`, `calendar.view`, `print.templates`, and `notifications.inbox` for mentions (all start off).
> 4. Not planned anywhere: T03's put-off screens (history block, related-records block, attachments, per-field conflict choice) and an administrator's "delete" on others' comments (`comments.list` would have to say `canRemove`).

## Server procedures missing

None proven. A step that finds one writes `STATUS: BLOCKED` with the proof; the track session tells the chain session first.
