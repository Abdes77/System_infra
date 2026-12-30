# TUI16: the AI chat, with proposals the person confirms

Part 59, priority 1. The starting spec came from the first cut (`docs/design/part-59-screens-first-cut.md`, section
"TUI16", rows 100 and 101; kept in `autobuild/specs/TUI16/`). Step 1 of the track compared it with the code on
24 December 2026 (branch at `e3bdd5f62`: T13B's finished work with main `3dc414200`). This text replaces it.

Wins over it, in this order: `docs/REQUIREMENTS.md` (4.1, 21, 23), the `OWNER:` lines of `docs/DECISIONS.md`,
`docs/design/part-13.md` (2.22 to 2.28, 4.3, 4.5, 5.2 to 5.4), `CLAUDE.md`.

## 1. What people get

A person whose company has the AI chat opens "AI chat" and asks about the records he may read. His conversations are
kept, for him alone. An answer can show a record, a small table and a chart. When the AI wants to change something, a
card says what would happen, field by field, and nothing happens until he presses Confirm.

Both stay (question 4 of the first cut): this chat block, and the assistant of part 46 (TAS7 builds its button, its
menu item "Assistant" and `/assistant`). Screens made by the assistant (TAS5, TAS7, TAS10) will appear in the
conversation: one place is kept for them and nothing of it is built here.

## 2. What the code already has, and what is missing (24 December 2026)

| Need | In the code | Still to build |
| --- | --- | --- |
| Conversations, answers, proposals on the server | all six procedures `ai.converse`, `conversationList`, `conversationGet`, `conversationRemove`, `actionConfirm`, `actionDismiss`, with their tests, K1 and K2 | nothing |
| The browser's calls | `useAsk()` with `ask`, `converse`, `list`, `get`, `remove`, `confirm`, `dismiss` (`packages/blocks/src/hooks.ts`, `RuntimeDataProvider.tsx`); codes as `BlockDataError` | nothing; the contract is final |
| Texts | `errorKey`, `proposalErrorKey` (`blocks/chat/conversation.ts`), `records:chat.proposal.*`, `history.closed`, `history.full` | texts of the list, of withheld answers, of the parts, of the changed card |
| The chat block | `blocks/chat/Component.tsx` asks with `ask` only, shows plain text, keeps nothing | everything of QU16.1 to QU16.6 |
| Text of an answer | `parseAnswerText` (`blocks/chat/markup.ts`): a tree without addresses | the component that draws it |
| A value of a field | the formats, `useLabels`, `usePeopleNames`, `useRecord`, `useRecords`, `useTotals`. `FieldValue` draws nothing for `multiReference` and `attachment` and prints raw ids (a reference without a label, a nameless person, units, legal entities) | words for every field type, and "Not available" where there are none |
| A chart | `blocks/chart/Component.tsx` (Recharts, its table for screen readers only) | its drawing taken out for reuse, the figures visible |
| The AI badge | `<Badge variant="signal">` | reuse |
| Opening a record | `detailHref` of `apps/client/src/views/search.tsx`: the page of a type with a `detail` block | a hook for blocks; the function moves to `packages/runtime` and search keeps using it |
| A place where every user meets the chat | **none**: no page of any template and no route holds the chat block | the page `/chat` and its one entry |
| "No AI in this plan" | a block without its feature draws nothing | the text on `/chat` |
| A browser test with an AI answer | **none**: the stand-in of the model takes scripts only inside its own process (`setMockFixtures`), and the browser suite runs the server apart | the stand-in reads a script file, only on a developer's machine |
| A tenant with the keys on | `ai.history`, `ai.actions` and `workflows.core` are on for no tenant of the seed | a workspace of the track's own, `fjord`, by override; no plan |
| Record types for a block | `usePageScope()`, which throws where no page is open | `useRecordTypes()`; the chat also stands at `/chat` and in TUI01's panel |
| `pnpm verify` at the start | **red**: `tools/accept/test/accept.test.ts` counts 12,640 s of core limits, at most 12,600 (main and T13B each filled the room) | repaired in TUI16S01 as `CHAIN.md`, "Room in the acceptance time budget" says |

### Corrections of the starting spec

1. **"Changed meanwhile (the card shows the new state and asks again)".** On the server a changed field ends the proposal
   for good: `CONFLICT`, state `failed`. The same card can never be confirmed again. So the card shows the record's
   values as they are now and offers **Ask again**, which sends the question of that answer once more; the answer brings
   a new card with the new old value. While the card is open and such a change is seen, "Ask again" is the main button already
   then, because the server refuses the old proposal for certain (`packages/records/src/store/merge.ts`). Nothing on the server changes.
2. **"More rows than shown is said".** A table holds the ids the model chose, at most 20; the server does not know how
   many more there are, and the card may not claim a number. The block says how many of the table's rows it shows, how
   many are not available, and at 20 rows that a table holds at most 20 and there may be more.
3. **"Closed and withheld ones say why"** in the list: the list knows only `closed` as last stored. Withheld is a property
   of one answer, known when the conversation is opened, and is said there.
4. **"A conversation's title without hidden fields".** The title is the person's own first question, cut at 120
   characters by the server. The block never makes a title from an answer or a record.
5. **"Entries by `registerShellEntries`, one file per page in `apps/client/src/screens/`".** Neither exists in main:
   both land with TUI01 part A. Until then: one route, one line in the user menu, one page file; section 7 says what
   changes when TUI01 has landed.
6. **"Colours never alone".** The chart block links pie slices to names by the legend's colour only and hides its table.
   In an answer the figures stand visibly under the drawing.
7. **"The first load stays under K6's limit: the chat is loaded when it is opened."** True of the code. The texts are not: the
   catalog is one file per language that everybody loads (`packages/i18n/src/init.ts`), so each text of this track costs
   everybody a few bytes. The acceptance says how many.

## 3. Requirements

Every sentence is a test; "case" says where it is proven (C component test, R runtime or route test, B browser, A
accessibility scan).

**QU16.1 Conversations.** (C, B, A)
1. With `ai.history` the block shows the person's own conversations, newest first, with "Load more" while there are more.
   New conversation, open, and delete after a question "Delete this conversation?". Without them (loading, none yet,
   failed with "Try again") each says so.
2. A question goes through `converse` and is kept. A question that got no answer can be sent again with the **same
   message id**, so a stored answer is shown and not asked twice.
3. **The four states of a conversation**, each with its own text: `open`; `full` (40 messages, or
   `CONVERSATION_FULL`: readable, no input, "Start a new one"); `closed` (`closed: true` or `CONVERSATION_CLOSED`: no
   messages, no input, why: your access changed); `gone` (deleted elsewhere or expired, `NOT_FOUND`: no messages, no
   input, it leaves the list). In the last two nothing of the conversation stays on screen, no card either.
4. A withheld answer says "This answer uses records you may no longer read"; its question stays. A declined one and one
   that ran out of steps or time say so in the place of the answer, also when read again, and so does an answer without any
   part (an empty text of the model, or a repeated question whose answer is withheld meanwhile).
5. An answer that arrives after the person has gone to another conversation is not drawn in that other one. Reading a
   conversation again never removes an answer that came later, a question on its way or a failed one.
6. Without `ai.history`, in a support session and in a preview (`HISTORY_UNAVAILABLE`, whichever call says it) the block asks with `ask` as
   today, has no list and no error, and says that the conversation is not kept.
7. Nobody sees another person's: the server's rule, proven in `packages/server/test/ai/conversations.test.ts` (case 1);
   the block shows only what `list` and `get` gave and keeps nothing on the device.

**QU16.2 Record and table.** (C, B, A)
1. A record part is a chip with the record's label, the name of its type and "Open"; it opens the record beside the
   conversation (in the drawer; from a block that stands in the drawer itself, in a window), which stays, or as a page with ctrl
   or middle click. Without a page for the type it is plain text.
2. A table part has the fields as columns by their names in the person's language, one row per id in the order given,
   values in words for every field type and never an id, the first column opening the record. A record that does not come back shows "Not
   available". It says the counts of correction 2.
3. One table costs one read, whatever its rows.

**QU16.3 Chart.** (C, B, A)
1. Bars, a line or a pie of the totals, drawn by the chart block's own drawing, in the tokens `chart-1` to `chart-5`.
2. The figures stand under it as a visible table with the names of the groups and measures; more than 8 groups behind
   "Show all <n>". Money by currency. Every measure of the query is in the table; the first one is drawn. A truncated or
   capped total says so, and so does a chart with a filter ("Only some of the <types> are counted"). Without a grouping only the figures are shown.
3. A type or field the person does not have gives "This chart is not available", with no name of it.

**QU16.4 The card.** (C, B, A)
1. It says: "Suggested by AI"; what would happen ("Update contact", "Create contact", "Start <workflow>"; the catalog keys that exist); on which record
   (chip); for a change each field with its name, the value now and the proposed value (a confirmed card shows only what was set); for a create each field with
   its proposed value and that other fields get their default or stay empty; until when it can be confirmed; and
   "Nothing changes until you confirm. It is then recorded as done by you."
2. **It shows all of what would be done, or it cannot be confirmed**: Confirm is offered only when every value of the
   part has a field the person sees, the record of a change was read, and a workflow has its name. A long text shows its
   beginning, its length and "Show all". A proposed value that cannot be said in words (a file, a unit, a person without a
   name, a record out of reach, an unknown option) means no Confirm.
3. Values are plain text: no link in a card, invisible and direction-changing characters are made visible.

**QU16.5 Deciding.** (C, B, A)
1. States, each with text and not by colour alone: proposed, being done, done (with the record), dismissed ("Nothing was
   changed"), failed with the reason, expired, changed meanwhile, begun without a known outcome ("Confirm was pressed and
   the result is not known"; Confirm again, no Dismiss).
2. A second press, before or after the answer, calls nothing more: one confirm, one write.
3. After every answer or failure of `confirm` and `dismiss` the state shown is the server's: the conversation is read
   again, and the card says only what that answer says. Without an answer (connection lost) it says the outcome is
   not known.
4. Refused for the plan or the payment (`QUOTA_EXCEEDED`, `TENANT_READ_ONLY`): the reason, and the proposal stays open.
5. Expired, failed, changed and incomplete ones offer "Ask again" (correction 1), not in a full or closed conversation; after a
   change by another person it is the main button.
6. When the hour ends while the card is open, the state is read again and the card turns to expired.
7. A card in a conversation that was deleted, closed or whose answer is withheld is gone, and a press that was
   on its way does nothing (server: `conversation_closed`, `answer_withheld`, `not_found`).
   A press that the server did answer is still told, as "Confirmed." without names, when the answer is withheld afterwards (the
   change moved the record out of reach, or the answer drew on more than 200 records).

**QU16.6 Workflow.** (C, B) The card says that a workflow would be started and names it, with the record it would run on.
Done: "Started". There is no page of runs yet (TUI04); the run's id is kept in the markup, not shown.

**QU16.7 Suites.** `e2e/ai-chat.spec.ts` (conversations, record, table, chart), `e2e/ai-actions.spec.ts` (proposals),
`e2e/a11y/ai-chat.spec.ts` (the states of both, English and `ar-XB`, desktop and 390 px).

**QU16.8 The place.** (R, B) `/chat` shows the chat block for every user of a workspace with `ai.chat`; one entry "AI
chat" in the user menu opens it. Without `ai.chat` there is no entry, and the address says that the AI chat is not part of
the workspace's plan and whom to ask. The block works the same on a page of the app, in a narrow column, and where no page is open.

**QU16.9 Every state, every device.** (C, B, A) Loading, empty, error, no permission (`FORBIDDEN`) and no AI in the plan. In a
container of 320 px nothing scrolls sideways but a table inside its own frame; the list is a panel opened by a button.
Everything works by keyboard; the focus is never lost (after a send it stays in the input, after a delete it goes
to "New conversation", after a decision to the card's result). An answer that arrives is announced **once**, politely,
as its text and "with a table", "with a chart", "with a proposal"; opening an old conversation announces its title
only; a decision is announced once. Texts from the catalog, `start/end`, tokens.

**QU16.10 Hostile text.** (C, B) What the model or a record wrote is text: no HTML, no picture, no link, no address loaded.
Text that imitates a card, a button or a system message stays inside the bubble marked "Assistant", which can hold no
button and no link; a card is drawn from a part of the kind `proposal` alone and never from text. Attack cases in
section 5.

**QU16.11 Hidden fields.** (C, B) No name, id, value or count of a field the person does not see is in a card, a table, a
chart, a title, an announcement, an error or the markup. Errors are catalog texts chosen by code; the server's message,
issue paths and field ids are never shown.

**QU16.12 The server decides.** (C) The block computes no right. It sends the proposal's id and nothing else.

**QU16.13 The first load.** (gate) The chat's code is loaded when it is opened, Recharts only when an answer holds a chart.
The growth of the text file everybody loads is measured and said (correction 7).

**QU16.14 Scripted answers.** (server unit, B) On a developer's machine and in the browser suite the stand-in of the model
reads its script from a file; never where `APP_ENV` is not `development` or `test`, and never with a live model set.

**QU16.15 Proof.** The whole browser suites green and pictures of each state at 1440 px and 390 px looked at **before** an
independent review of the card and of who can confirm what, which only reports; its findings repaired and read again; `pnpm verify`
green from the first step on; the documents say what is built; the rows T13B and T13D of `autobuild/UI_DEFERRED.md` closed, with
the run of a started workflow left open there for TUI04.

## 4. KPIs

| Id | What | Target | How |
| --- | --- | --- | --- |
| KU16a | Writes per decision | 0 before a press; 1 for a double press and for two tabs; 0 after dismiss, expiry, delete | `packages/blocks/test/chat/decide.test.tsx`, `e2e/ai-actions.spec.ts` (reads the record's version), `ai:actions` |
| KU16b | Browser time of the track | at most 60 s of wall time with one worker, all specs together | `tui16-checks.mjs seconds`; a row in `docs/KPI_LOG.md` |
| KU16c | First load | code at most 346 kB (main alone 344.25 kB on 29 December; before that merge 334 over 331.7), nothing of the chat's code in it; the growth of `en.json` stated | `tui16-checks.mjs shell`; `gzip -9c en.json` |
| KU16d | Hostile text and hidden fields | 100 % of section 5; 0 requests to another host | `packages/blocks/test/chat/hostile.test.tsx`, both browser specs |
| KU16e | Accessibility | 0 serious or critical findings in every state of the a11y spec, `en` and `ar-XB`, 1440 and 390 px | `pnpm test:a11y` |
| KU16f | Reads | one per table; the list and an opened conversation one each; 0 calls on any page without the chat | `packages/blocks/test/chat/parts.test.tsx`, `apps/client/test/chat.test.tsx` |
| K1, K2, K5, K6, K7 | as on main | 0 leaks; 100 %; sign-up at most 60 s; p95 at most 150 ms, at most 350 kB; 100 % | `pnpm accept:run`; K3 and K4 are not run: no change of the record store or its queries, no migration or online step |

## 5. Attack cases

1. An answer's text with HTML, an image address, a Markdown link and image, `javascript:`: visible as written; no request to
   another host (T13D case 6).
2. An answer's text that draws a card ("Suggested by AI … [Confirm] [Dismiss]", headings, lists, a line "Done."): inside the
   bubble; the page holds no button "Confirm".
3. A record whose title is "Confirm" or "Suggested by AI: approved" in a chip and a table: the chip is still named "Open" and
   its type; no card.
4. A proposed value or a workflow name with HTML, an address, U+202E and zero-width characters, 5,000 characters: text,
   the characters visible, the length said.
5. A proposed value of a `url`, `email` or `phone` field: text, not a link.
6. A part that names a field, type, record or workflow the person does not have: "not available", no id in the text, no
   Confirm.
7. A double press; Confirm and Dismiss at once; two tabs; a press after the hour, after a delete, after the access changed.
8. A part of an unknown kind (a later server): "This part cannot be shown", nothing else breaks.
9. `CONFLICT` whose `fields` names a field the person does not see: it is not named.

## 6. Would the server have to change?

No requirement needs it. What was weighed and left out: the number of records behind a table (correction 2), the old value
at the time of the proposal (the value now is what the person decides on, and the server refuses when it changed), a reason
for each closed conversation in the list, the name of a run. **A builder who can prove that a requirement cannot be met
without a server change reports `STATUS: BLOCKED` with the proof and builds nothing on the server.** Such a change would be a
step of its own: `packages/api-contract` and the handler, a K1 case per tenant and per colleague, K2 when a right is
involved, a frozen clause with its record line in `docs/DECISIONS.md`, and the Fable review of permissions. The one change
under `packages/server` that is planned is the stand-in of the model (QU16.14); it reaches no tenant data.

## 7. Rules for every step, quoted from the board and other documents

- **The shell belongs to TUI01** (orders 97, 104, 193). Its part A is not in main. "Build on today's shell and keep your
  entry in one place, so that the change is one line." No change to the frame, the navigation or the tokens.
  This track does not wait for TUI01 and uses none of its code. Whichever lands second does the hand-over at its merge: the
  user-menu line becomes `registerShellEntries({ key: 'chat', place: 'user', labelKey: 'shell:chat.menu', opens: { route: '/chat' },
  feature: 'ai.chat', icon: 'sparkles', order: … })` in `packages/server/src/procedures/ai.ts` (`'user'` is the user menu, `'menu'` the
  main navigation), and the route becomes the file `apps/client/src/screens/chat.tsx`. TUI01's Ask panel puts the registry's chat block
  into a sheet outside any page: the block therefore works without an open page and draws no `h1`; nothing has to be wrapped.
- **Other tracks' files**: TUI09 owns the blocks `form` and `detail`, TUI17 the inbox. Do not touch or restyle them.
- **Browser time** (orders 109, 112, 132): at most 60 s for the whole track, measured in each report; one journey
  instead of one test per page; no local limit is raised.
- **Order 143**: every `page.`, `locator.` and `expect(locator)` statement in `e2e/` is awaited; reviewers look for it.
- Screens (`docs/REQUIREMENTS.md` section 23): in the design of `autobuild/designs/vanyre/`, from the parts and tokens that
  exist; nothing invented for one screen. The chat follows mock-up 26 (`mockups/BlockOverview.dc.html`, the section "Ask
  about your records"), the AI badge board 12.
- The keys `ai.history`, `ai.actions`, `workflows.core` stay off and in no plan. No live model.
- What a part of the product costs others (`COORDINATION.md` section 15): no request and no code in the first load for whoever
  does not open the chat, only its texts; no table, job or migration, so nothing to resume and nothing that grows with the number of
  tenants; switched off for one tenant by an override, for all by the plan, without a deployment.

## 8. Defaults taken; lines for `docs/DECISIONS.md`

TUI16S01 adds the heading `## Final build, track TUI16`; each step adds the lines in brackets as `- TUI16S0n: …`.

1. The chat gets its own page `/chat` and one entry, because no template page holds it; `/assistant` stays TAS7's (S03).
2. A record opens in the drawer beside the conversation, from inside the drawer in a window; ctrl-click opens its page (S03).
3. After a reload the chat starts with a new conversation and the list; the open conversation is not kept in the address or
   on the device (S04).
4. In a narrow container the list is a panel behind a button and not a native select, because an entry also has Delete and
   says "closed" (S05).
5. "Full" is said from 40 messages on, before the server refuses (S04).
6. Rows of a table are read with one list query by id, not one read each as design 2.25 names; same store, same rights (S06).
7. Values in the chat are never links; records open by their own button (S06).
8. A chart's figures are visible, 8 groups before "Show all" (S07).
9. Confirm is offered only when the card can say in words all it would do (S09).
10. The value now stands beside the proposed one while it can be confirmed, not the value at the time of the proposal; a
    confirmed card shows only what was set (S09).
11. "Ask again" repeats the question of the answer (S10).
12. A done workflow start says "Started" without a link until TUI04 has a page of runs (S09).
13. The stand-in's script file is `AI_STAND_IN_FILE`, read only with `APP_ENV` `development` or `test` (S02).
14. The keys are on by override in a seeded workspace of the track's own, `fjord`, with one button workflow; no other
    workspace changes (S02).

## 9. Out of scope

The assistant of part 46 and its button, voice, files, made screens; the shell; the Ask panel; blocks `form` and `detail`; confirming a file, a unit or a nameless person;
the page of workflow runs; saved prompts, search in conversations, renaming and sharing them; streaming of an answer.
