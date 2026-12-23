# Spec of track TUI17: the inbox and meetings

Part 59, priority 1, chain C, branch `claude/final-build-tui17`. Written 23 December 2026 from
`docs/design/part-59-screens-first-cut.md` (section TUI17), `docs/REQUIREMENTS.md` section 23, the rows of
`autobuild/UI_DEFERRED.md` below and the code of main 507155d4f. It wins over the first cut where they
differ (section 9 says where and why). Step ids `TUI17S01` onwards. No migration, no online step, no new
feature key, no new setting of the shell.

For whom: a member who talks to customers, on a desktop or a phone. They see one list of leads over all
channels, open a lead, read everything that was said on every channel in one timeline, answer, let the AI
answer or take over, and book a meeting. A member with the grant `customize` sets the meeting hours.

## 1. What stands in main and is used as it is

- Procedures: `packages/api-contract/src/contract/inbox.ts` (`inbox.leads.*`, `inbox.messages.*`,
  `inbox.conversations.*`), `schedule.ts` (`schedule.*`), `files.ts` (`files.info`, `files.download`),
  `people.ts`, `connections.ts`. Server: `packages/server/src/procedures/{inbox,schedule}.ts`.
- Blocks: `docs/BLOCKS.md` is the recipe. A capability that is no record query reaches a block as an
  optional member of `BlockRuntime` with a hook in `@erp/blocks`, filled by
  `packages/runtime/src/data/*.ts` over an optional namespace of `RuntimeApi`. The exemplar is the timeline:
  `useTimeline` (`packages/blocks/src/hooks.ts`), `packages/runtime/src/data/timeline.ts`.
- A page with `feature` in the CRM template, and a `nav_item` on it, appear when the workspace has the
  feature and vanish without it (`packages/config/src/resolve.ts`: `pagesFor`, `resolveNavigation`). So the
  screens need no change in the shell to have a menu entry.
- Fixed settings pages: `apps/client/src/views/settings/connections.tsx` with `pageChunk` in `router.tsx`.
- Tests: the e2e stack runs the workers and has a test channel (`inbox.test.receive`), so a customer's
  message can be played.

## 2. Facts of the API every screen here must respect

1. `row.values` is keyed by field id. The id of a field is found through the resolved record type by its
   key (`inbox_conversation`, `inbox_message`, `lead`, `schedule_booking`); one shared helper does it. A
   type or field that the member may not see, or that is not there, shows as absent, never as an error.
2. The unread count is per lead and shared by all members. `leads.list` filters by channel, assignee **of the
   lead** (a user id or `null`) and unread, sorts by latest message only, and has no search. A page may be
   short or empty while `nextCursor` is set. A cursor belongs to its filter.
3. A new message notifies the conversation's assignee, else the lead's. `conversations.assign` does not
   change the lead's assignee.
4. `timeline` answers newest first; a new conversation makes its cursor `invalid_cursor` (start again at the
   top, keep what is shown until the new page is there).
5. `send` needs a `commandId`: one per press, kept for a repeat after no answer. A repeat may still answer
   `inbox_window_closed`. It takes text up to 20,000 characters or a template, never a file. A send pauses
   the AI and clears the unread count. `inbox_no_channel`: the member chooses the conversation.
6. The delivery state (`staged, stored, draft, queued, sending, sent, delivered, read, failed, skipped`) and
   the unread count are not record fields: the change feed does not report them.
7. `retry` and `markRead` check only the read right on the server. The screen offers "Retry" only to a
   member with the create right on `inbox_message`. (Finding for the API's owner, not changed here.)
8. `approveDraft` does not check the window; a closed one fails later as a failed message.
9. `setStatus('closed')` is a mark on the record; a new message does not open it again.
10. In the CRM template the role Sales may change only records it owns, and conversations made by the inbox
    have no owner: Sales reads, sends, retries and books, and gets `FORBIDDEN` for state, assignee,
    take-over and drafts. The type-level right in the resolved configuration says "allowed", so only the
    refusal tells. The rights are **not** changed by this track (section 8, D3).
11. Schedule: times come in UTC with the business's `timeZone`; `slotId` is the start; there is one schedule
    per workspace; a booking has no link to a lead; `bookings.upcoming` gives at most 100 rows and no
    cursor; `cancel` does not cancel at Calendly; `settings.set` replaces all rules and needs the version,
    which `bind` raises; an unbound schedule answers `schedule_not_bound`.
12. `/inbox` is taken: mails and push messages link to it as the place of the member's **notifications**
    (`/inbox?n=<id>`). This track does not use that address.

## 3. Requirements

### The one new procedure

- **QU17.1 `inbox.conversations.replyOptions({ id })`**, feature `inbox.core`, effect read, no grant. Without it a
  member cannot use a WhatsApp template (`inbox.whatsapp.templates.list` needs `customize` and a channel id no
  member gets), so the row of line 348 cannot work. It answers
  `{ maySend, window: { state: 'none' | 'open' | 'closed', closesAt }, templates: [{ name, language, body, params: [{ key }] }], templatesCut }`.
  - The conversation must be readable by the caller, else `NOT_FOUND`; an unbound inbox answers as its
    neighbours do.
  - `maySend` is the create right on messages, evaluated as `send` does. Without it `templates` is empty.
  - `window` comes from `readWindowThread` and `windowVerdict` for a member's text now; no second rule.
  - `templates`: only for a WhatsApp conversation of a workspace with `inbox.whatsapp`; the **approved** ones of
    that conversation's own channel, by name and language, at most 200 (`templatesCut` says there are more);
    `params` from the same reading of the body that `checkTemplateParams` uses. No channel id, no external id,
    no rejection reason, no category.
  - Tests: contract, isolation (another tenant's conversation; the tenant's own templates only), a matrix case
    (admin, sales, viewer, a role without the type), key off. An independent review that did not see the work.

### Data layer

- **QU17.2 Hooks.** `useInbox()` and `useMeetings()` (with their types) in new files of `packages/blocks/src`, over optional
  members `inbox` and `meetings` of `BlockRuntime`; filled in `packages/runtime/src/data/inbox.ts` and
  `meetings.ts`; absent without `inbox.core` or `schedule.core`, or without the client's namespace. AI calls are
  absent without `inbox.ai.reply`, files without `files.attachments`. Blocks import no API client. A type test
  ties the hook types to the contract, as `TIMELINE_ENTRY_MATCHES_CONTRACT` does.
- **QU17.3 Fresh without cost.** The cache keys are not under `records` (that prefix is copied to the device;
  customers' messages are not). With the change feed, an entry for the lead, conversation, message or booking
  type re-reads what is on screen, and once more 5 s later (the unread count is written after the record).
  Without the feed the list and the open timeline are read every 30 s. While a message on screen is `queued`,
  `sending` or `staged`, its first page is read every 3 s for at most 60 s, then at the normal pace. A hidden
  tab reads nothing. No read runs on a page without these blocks.
- **QU17.4 Refusals** become catalog texts in the client by their code, each with what to do next; an unknown code gives a
  plain general text. The server's English `message` is never shown. What the member typed is never lost by a
  refusal, a lost connection or a refresh of the data.

### The list of leads: block `inboxLeads` (feature `inbox.core`; board 13, phone 19)

- **QU17.5** Leads by latest message: name (or "Unknown"), the preview of the latest message on one line, its time (relative, the
  full time for a screen reader and on hover), an icon with a text alternative for every channel the lead
  used, the unread count as a badge and the name in bold when above zero, the person assigned. A table on the
  desktop, cards at phone width. "Load more"; a short page with a cursor goes on loading by itself up to
  three pages, then shows the button.
- **QU17.6** Filters: channel, assigned to (all, me, nobody, a person found by name), unread only. They stay while the
  member opens a lead and comes back. Changing one starts at the top.
- **QU17.7** A row fires `open` with the lead's id; the page decides what opens. States: loading, no lead yet, no lead for
  this filter (with "Clear filters"), not set up (for `customize`: what to do), no right, error with "Try again".

### One lead: block `inboxConversation` (feature `inbox.core`; board 24, bubbles of board 26)

Setting: the lead's id (an expression, as in `detail`). Slot `subject`.

- **QU17.8 Timeline.** All messages of the lead over all channels, oldest at the top, the newest in view on opening;
  older ones load on demand without moving what is being read. A new message does not pull the member down when they
  read further up: a button "New messages" does. Each message: side by direction, channel icon and name, author
  (customer, member by name, AI with the `signal` badge, system), time, day separators, e-mail subject,
  delivery state of outgoing ones in words, the reason of a failed one from the catalog. Text is shown as plain
  text with its line breaks; nothing a customer wrote becomes markup or a link that hides its address.
- **QU17.9 Reply box.** Text of several lines, "Send", and Ctrl or Cmd with Enter. "Answer on": the conversations of the lead,
  by channel and, where a channel has more than one, by the customer's address or subject; the one with the latest incoming
  message is chosen first; with a website chat that is not alone nothing is chosen and the member chooses. A
  send always names its `conversationId`. The sent message stands in the timeline at once as "being sent" and is
  replaced by the server's. Without the right to send there is one sentence instead of the box. A draft text is
  kept per lead while the page is open.
- **QU17.10 Retry.** "Retry" on a failed message, with the reason beside it.
- **QU17.11 Read.** Opening a lead with unread messages marks it read once the timeline is shown and the tab visible, also when a
  message arrives while it is open. "Read by all" is meant: the count is shared; the screen says so nowhere, but
  the member can see it in the texts of the help line of the filter.
- **QU17.12 State and people.** The header shows the lead (name, e-mail, phone as far as the member may see them) and
  "Assigned to" for the lead (written through the record's update with its version; the filter of the list and
  the notifications follow it). Each conversation shows its state (open, waiting, closed) and, when it has one
  of its own, its assignee, and lets the member change both (`expectedVersion`; at a conflict the new value is
  shown and nothing is overwritten). A `FORBIDDEN` puts the old value back and says who can change it.
- **QU17.13 Attachments.** The files of a message (feature `files.attachments`): PNG, JPEG, GIF and WebP as a picture
  with its name as text alternative and a fixed frame so that nothing jumps, others by name and size with "Download". The signed
  link lives 60 s and is asked for when the picture comes into view or the member presses. Being checked,
  blocked and failed files say so. The files of a message are asked for only when its field is not empty.
- **QU17.14 Templates.** For a WhatsApp conversation whose window is closed (by `replyOptions`, or by the refusal) the text box gives way to the
  template picker: search by name, language, one input per parameter, the filled text as preview, "Send". Text typed
  before stays for later. Messenger and Instagram say that the customer must write first. A window that closes in less
  than one hour is announced above the box.
- **QU17.15 AI** (feature `inbox.ai.reply`). Per conversation: the AI answers, is paused (until when, or until given back), or is
  off; "Take over", "Take over until I give it back", "Give back". A draft of the AI stands in the timeline as a draft with
  "Send", "Edit" (then "Send") and "Discard" (asks first). A draft that was replaced or already sent meanwhile is
  said so and re-read. Only AI items use the colour `signal`.
- **QU17.16 Place for the subject** (order 85, for TPO6). The slot `subject` stands above the messages. Empty, it takes no
  room and leaves no heading. TPO6 fills it; the block hands it nothing but what a slot gets.
- **QU17.17 Sentence above the reply box** (order 85, for TPO6). `replyNoticeKey(channelKind)` in
  `packages/blocks/src/blocks/inboxConversation/reply-notice.ts` gives a catalog key or null; today null for all
  six kinds. The text stands above the box, belongs to it for a screen reader (`aria-describedby`), and changes with
  "Answer on". TPO6 adds its kinds there and "Everybody can read your answer" to the catalog.

### Meetings: block `meetings` (feature `schedule.core`; boards 13, 23, 25)

- **QU17.18 Book.** "Book a meeting" opens a drawer (board 25): first the day (a month calendar with only days that have a free
  time enabled, plus "next free time"), then the time, then title, name, e-mail, phone, place, notes. Times are shown in the
  business's time zone, named, and with the member's own time beside it when it differs. Slots are asked for 31 days at a time. `schedule_slot_taken`, `_unavailable`
  and `schedule_day_full` re-read the free times and keep everything typed. One `commandId` per booking, kept for a
  repeat. Field refusals stand at their field.
- **QU17.19 From a lead.** The header of `inboxConversation` has "Book a meeting" when the workspace has `schedule.core` and the member the
  create right on bookings; name, e-mail and phone are filled in from the lead. The booking has no link to the
  lead (fact 11); the title carries the lead's name.
- **QU17.20 Upcoming.** The coming meetings by day: time, title, customer, how to reach them, place, person, where it came
  from (member, AI, Calendly), held or confirmed. "Cancel" asks first, and for a Calendly meeting says that it stays in
  Calendly and must be cancelled there. At 100 rows a line says that later ones are in the calendar. States as in QU17.7.
- **QU17.21 Calendar.** The template's page "Meetings" has, below the block, the existing block `calendar` over
  `schedule_booking`, with moving switched off (a move does not check the free times). Nothing new is built for it.

### Settings, Scheduling: `/settings/scheduling` (grant `customize`; boards 21 v2, 25)

- **QU17.22** Hours by weekday (up to four spans a day, "Closed", "Copy to all weekdays"), time zone (searchable), length, steps, buffer
  before and after, shortest notice, how far ahead, most per day or no limit. Checked in the form by the
  contract's `scheduleRulesSchema`, each problem at its field. Saved with the version; at a conflict the page says that somebody
  else saved, keeps what was typed and offers to load the new values. Leaving with unsaved changes asks first.
- **QU17.23** Not set up: "Set up meetings" (`bind`), or in words what is missing when `bind` would be refused. `bind` re-reads the version and keeps what
  was typed.
- **QU17.24 Calendly** (feature `schedule.calendly`): choose an active Calendly connection or go to Settings, Connections to add one;
  "Connect", state, last check, last error in words, "Disconnect" (asks first). The key itself is never asked for here.

### Pages and menu

- **QU17.25** The CRM template gets the pages "Inbox" (`inboxLeads`), "Conversation" (`inboxConversation`, parameter the lead;
  opened by `open` as a page, not a drawer), both with feature `inbox.core`, and "Meetings" with `schedule.core`; the entries
  "Inbox" and "Meetings" in the menu, for all three roles. An upgrade of a workspace that changed its pages keeps its
  changes; the pages without the feature are not there. The blocks can also be placed by the builder on any page.
- **QU17.26** `router.tsx` gets the one route of `/settings/scheduling`, loaded as its own chunk. The menu entry of that
  page is asked of TUI01. Until it is there the block `meetings` shows "Meeting hours" to a member with `customize`.

### For every screen

- **QU17.27** Loading, empty, error and no-right states; phone width 390 and right-to-left; keyboard only; a screen reader
  (the timeline is a `log` that announces new messages, not the whole list); texts from the catalog namespaces
  `inbox` and `meetings`; colours by tokens; start and end; no new part where `@erp/ui` has one. A chip or
  segmented control that is missing is made inside the block, not in `packages/ui`.
- **QU17.28** A browser test of each main way, `pnpm test:a11y` on each screen in both languages, pictures of each screen at
  desktop and phone width in the step reports' folder for the owner's page.

## 4. KPIs

| Id | What | Target | How |
| --- | --- | --- | --- |
| K1 | Isolation | 0 leaks, the new procedure covered | `pnpm kpi:k1 --gate` |
| K2 | Permission matrix | 100 %, the new procedure in it | `pnpm kpi:k2 --gate` |
| K6 | First load of the client, navigation | at most 350 kB gzip, p95 at most 150 ms; the blocks are lazy chunks, the shell grows by at most 4 kB gzip | `pnpm bundle:report`, `pnpm kpi:k6` |
| KU17.1 | Reads of an open screen, nothing happening | at most 2 inbox requests a minute per block with the feed off, 0 with the feed on, 0 in a hidden tab | unit test with fake time over the data layer |
| KU17.2 | One press, one message | 0 doubled in 200 sends with a lost answer | unit test over the data layer, and the server's own test of `commandId` |
| KU17.3 | A long conversation | 500 messages loaded: typing in the reply box re-renders no message | render-count test |
| KU17.4 | `replyOptions` | p95 at most 150 ms with 200 templates and 1,000 tenants of data in the test database, no sequential scan | timing in its own test script |
| KE2E | Browser suite | every new test passes; the suite within 2,400 s and a11y within 600 s; floors raised by what is added | `pnpm test:e2e`, `pnpm test:a11y` |

At 5,000 tenants an open screen costs what KU17.1 says and nothing else runs. Nothing here is a job. Off for one
workspace: the keys `inbox.core`, `schedule.core`, `inbox.ai.reply`, by plan or override, without a deployment.

## 5. The rows of UI_DEFERRED.md

| Line | Built by | Remark |
| --- | --- | --- |
| 224, 240 | QU17.5 to 7 | the inbox by lead |
| 241 | QU17.8 to 12 | lead view, reply, read, state, assignee, retry |
| 265 | QU17.15 | AI state and drafts |
| 306 | QU17.22 to 24 | scheduling settings, Calendly |
| 307 | QU17.18, 19 | book |
| 308 | QU17.20, 21 | upcoming, cancel |
| 348 | QU17.1, 14 | template picker |
| 351 | QU17.13 | attachments (showing; sending files is not in the API) |
| 353 | QU17.9 | choice for a website chat |

Not of this track although near it: 238, 239, 242, 264, 266, 345 to 347, 349, 350, 352, 361 (TUI18).

## 6. Files this track owns

- `packages/blocks/src/blocks/{inboxLeads,inboxConversation,meetings}/**`, `packages/blocks/src/{inbox,meetings}*.ts`, `packages/blocks/src/{inbox,meetings}/**`,
  `packages/blocks/test/{inboxLeads,inboxConversation,meetings,inbox}/**`
- `packages/runtime/src/data/{inbox,meetings}.ts` and their tests
- `apps/client/src/views/settings/scheduling.tsx`, `apps/client/src/views/settings/scheduling/**` and tests
- `packages/server/src/inbox/reply-options.ts` and its tests
- `e2e/inbox.spec.ts`, `e2e/meetings.spec.ts`, `e2e/a11y/inbox.spec.ts`, `e2e/fixtures/gallery/{inboxLeads,inboxConversation,meetings}.json`
- the catalog namespaces `inbox` and `meetings`

One line or one entry each, in files others share: `packages/blocks/src/{standard,index,hooks}.ts`,
`packages/runtime/src/data/RuntimeDataProvider.tsx`, `packages/api-contract/src/contract/inbox.ts`,
`packages/server/src/procedures/inbox.ts`, `packages/i18n/{locales/*,src/init.ts,test/i18n.test.ts}`,
`apps/client/src/router.tsx`, `templates/crm/objects/{pages,navigation}.json`, the lists of block types and of
isolation and matrix cases, `packages/server/src/ai/block-catalogue.json` (generated).

Never touched: `packages/ui/**`, `packages/blocks/test/contract/**`, `packages/runtime/src/nav/**`, `apps/client/src/views/shell.tsx`,
`packages/ui/src/styles.css`, roles of the template. TUI18 owns the channels, AI settings and knowledge pages, and the widget;
it may add keys to the namespace `inbox` under a prefix of its own.

## 7. Asked of the shell (TUI01), on the board through the chain session

1. A line in the list of settings entries: `/settings/scheduling`, label `meetings:settings.title`, feature `schedule.core`, grant `customize`.
2. A small number at the menu entry of the page that holds `inboxLeads`: the interface is TUI01's (QU01.5); no
   procedure gives a cheap total of unread leads today, so nothing is delivered for it here (section 8, D6).
3. The icon of a `nav_item` (`inbox`, `calendar-clock`) is in the configuration but `toNav` does not pass it on.
4. The page's main button above the bottom bar on the phone (QU01.6): "Book a meeting" would use it; until then it stands in the page.
5. `/inbox` belongs to notifications and has no route: nobody in part 59 names it.

## 8. Decided by default (each gets its line in docs/DECISIONS.md)

- **D1** List and conversation are two pages, not two halves of one (boards 13 and 24; the same on the phone).
- **D2** Blocks on template pages, not fixed routes: a company can move, restrict or leave them out without code (requirements 4).
- **D3** The rights of Sales stay (fact 10). Widening them would let every salesperson change every conversation, which nobody
  ordered. It goes to `docs/OPEN_QUESTIONS.md` with the default "unchanged"; a company's admin can widen the role.
- **D4** Generic icons with the channel's name as text, not brand logos: the installed set has none and logos are trademarks.
- **D5** The keyboard sends with Ctrl or Cmd and Enter; Enter alone makes a new line, on every channel.
- **D6** No unread total in the menu in this track.
- **D7** Fields are found by their key in the configuration. A company that renames the key of a bound field sees that field empty here.
- **D8** Models as COORDINATION section 13. The review of QU17.1 is owed to Fable if the usage cannot be read: on Opus now, a line in `FABLE_OWED.md`.

## 9. Where the first cut is corrected

- 10 steps become more: the data layer, the one new procedure, the pages of the template, browser tests, review and acceptance are work the cut did not count.
- "Can start now" for the template picker was wrong: a member cannot list templates (QU17.1).
- The calendar (board 23) needs no building: the block exists (QU17.21).
- "Filters": what `leads.list` has; search and state are not in it and are not built (not built: no row asks for them).

## 10. Out of scope

Channels, AI settings, the test channel's console, the widget (TUI18); sending files; search in the inbox; a link from booking to lead; meetings per
person; changing a booking's time; the notifications page; live typing signs.
