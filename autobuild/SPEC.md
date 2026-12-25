# Spec of track TUI18: channels, AI replies, the knowledge base, and the chat on the company's website

Part 59, priority 1, chain C, branch `claude/final-build-tui18`. Written 23 December 2026 from
`docs/design/part-59-screens-first-cut.md` (section TUI18), `docs/REQUIREMENTS.md` section 23, the rows of
`autobuild/UI_DEFERRED.md` in section 2 and the code of main 84d043c3. It wins over the first cut where they
differ (section 9). Step ids `TUI18S01` onwards. No migration, no online step, no new feature key, no new
procedure (one read answers one more field, QU18.7), no new environment variable. Reviewed on 23 December 2026 by an agent that did
not see it being written; its ten "must" and ten "should" findings are worked in.

For whom: an administrator of a company (grant `customize`) who sets up once how customers reach the company
and how they are answered; and a visitor of that company's own website, who is anonymous.

The needs TINB, TINB2, TINB3, TKNW and TWEM are all in main.

## 1. What stands in main and is used as it is

- Contracts: `packages/api-contract/src/contract/inbox.ts` (`inbox.settings.*`, `inbox.channels.*`, `inbox.ai.settings.*`,
  `inbox.whatsapp.templates.*`, `inbox.widget.rotateKey`, `inbox.test.receive`, `inbox.messages.list`, `inbox.leads.*`),
  `knowledge.ts` (`knowledge.*`), `connections.ts` (`connections.create`, `.update`, `.list`). Their comments are the
  reference for every error code.
- A fixed settings page: `apps/client/src/views/settings/connections.tsx` is the exemplar (drawer or dialog form, write-only
  secrets, `SECRET_MUTATION`, `issuesOf`, `loadData`), and `email.tsx` with `email/` for a page of tabs. `pageChunk` in
  `apps/client/src/router.tsx`. What is reused from `connections.tsx` is imported, not copied; TUI06 owns that file, so it
  is not changed here.
- Parts: `packages/ui/src/components/ui/*` (Sheet, Dialog, Table, Tabs, Badge, Switch, Alert, Skeleton, Form ...).
- The website chat: `packages/server/src/routes/inbox-widget.ts`, `packages/server/src/inbox/widget/*`, the client package
  `packages/inbox-widget-client` (5,638 bytes gzipped as a script, limit KW2 15,360), `tools/build/widget.mjs`.

## 2. Rows of UI_DEFERRED.md

| Row (track, step) | What | Built by |
| --- | --- | --- |
| TINB TINBS11, inbox settings | is the inbox bound, issues, "Bind" | QU18.1 |
| TINB TINBS11, channels page | list, add, edit, pause, remove, test | QU18.2, QU18.3 |
| TINB TINBS11, test channel console | write as a customer, see the answer | QU18.4 |
| TINB2 TINB2S16, verify mailbox | check now, send again, the state answered | QU18.3 |
| TINB2 TINB2S10, connect WhatsApp | ids, token, state | QU18.5 (the "webhook URL and verify token to copy" is **not built**, section 9) |
| TINB2 TINB2S10, connect Messenger or Instagram | ids, token, state | QU18.5 |
| TINB2 TINB2S10, WhatsApp templates | list, sync | QU18.6 |
| TINB2 TINB2S10, website chat channel and snippet | allowed sites, greeting, new key, snippet | QU18.7 |
| TINB2 TINB2S18, chat on a tenant's site | bubble, start form, messages, files, 429 | QU18.8, QU18.9 |
| TWEM, the screen's own step | same, the served script, first real browser test | QU18.8 to QU18.11 |
| TINB3 TINB3S08, AI settings | on or off, manner, hours, prices, topics, hand-over, mode per channel | QU18.12, QU18.13 |
| TINB3 TINB3S04, trade and price norms | in the same screen | QU18.12 |
| TKNW TKNWS13b, knowledge page | facts by category, edit, archive, pin, order, add, quote and page | QU18.14 |
| TKNW TKNWS13b, website source | address, read now, state | QU18.15 |
| TKNW TKNWS13b, search box | try a question | QU18.15 |

Fifteen rows; each is marked "built by TUI18" in the table's own wording when its step is done (the documents step).

## 3. Facts of the API every screen here must respect

1. Every page needs `customize`. Features: channels `inbox.core`, and per kind `inbox.email`, `inbox.test`, `inbox.whatsapp`,
   `inbox.meta` (Messenger and Instagram), `inbox.widget`; AI `inbox.ai.reply`; knowledge `knowledge.core`, its website
   source `knowledge.crawl`. A kind whose key is off is not offered; a channel that exists although its kind is off is still listed by the
   server, which refuses every action on it (`feature_off`): it shows as "not in your plan", without actions. At most 20 channels (`inbox_channel_limit`). A member who may not open a page gets the not-found page,
   as on every settings page. A read-only workspace (`stage` `restricted`) sees everything and can change nothing.
2. `channels.create` refuses `inbox_not_bound`: with an unbound inbox the page offers "Connect the inbox" first and no "Add".
   The issues of `inbox.settings.get` come by key (`inbox_message.conversation`): the page names the type and field in words.
3. A test channel's and a mailbox's secrets are write-only (`secretNames`). A changed IMAP or SMTP **host** needs its password
   again (`secret_required`); the form asks for it as soon as the host is changed. A changed port or user does not.
4. A mailbox is `unverified` until its proof was found; it takes no `status` (no pause, no switching off), and changing its IMAP host or user sends it
   back to `unverified`: the form says so before saving. IMAP port is 993; SMTP 465 or 587.
   `verify` answers `verified`, `sent`, `pending`, `taken`, `suppressed`; refusals `rate_limited`, `send_failed`.
   The mailbox address itself (`externalId`) cannot be changed: another address is another channel.
5. `settings` in `channels.update` **replaces** the settings. A form sends back what it does not show: a mailbox's `folder` and
   `loopToken` must survive an edit.
6. A WhatsApp, Messenger or Instagram channel names a **connection** (`connections.create`, feature `connectors.core`, grant
   `config.edit.workflows`, which `customize` implies) and repeats the account id as its `externalId`. `connections.list`
   never gives a connection's settings back, so the page cannot show the business account id later. Adding is two calls: the
   connection, then the channel. If the second is refused, the connection exists: the form keeps it, says what failed, and a
   retry updates that connection and does not make a second one; cancelling removes it. One Page connection may serve Messenger and
   Instagram: an existing `meta_messaging` connection can be chosen, but its settings are not readable, so the account id is asked for all the same
   (prefilled from a channel that uses that connection). The form for a new Page always offers the optional Instagram id. To add an Instagram id
   later the form asks for both ids and sends the full `settings` to `connections.update` first.
7. `channels.test`: 10 an hour, for **every** kind whose key is on: a Meta channel proves its account again (`tryMetaChannel`; codes `inbox_connection_invalid`, `inbox_account_unproven`,
   `inbox_route_taken`, `invalid_setting`), a website chat its signing secret. `whatsapp.templates.sync` 10 an hour and only **queues**; the list is read again after it, and a newer
   `syncedAt` is one newer than the newest read before the press (server times are never compared with the visitor's clock).
8. `widget.rotateKey` changes the signing secret and ends every running conversation; the **public key and the snippet stay the
   same**. The button is called "End all running chats and renew the secret", not "new key".
9. A widget's `allowedOrigins`: at most 10 exact `https://` origins, no path. `https://example.com` does not cover
   `https://www.example.com`: the form offers to add the other of the two. The greeting has at most 500 characters.
10. `inbox.ai.settings.set` replaces **all** settings at a version that `inbox.settings.bind` also moves. On `CONFLICT` the form
    keeps what was typed, reads the new settings and says so. Issues come with paths (`settings.hours.weekly.monday.0.close`).
    At most 16,384 bytes in all (`too_large`). `get` always answers `issues`; when it is not empty the stored value was unreadable, the AI is off and the form
    holds the defaults: the page says it, and says before saving that saving replaces the stored value.
11. `aiMode` of a channel is changed through `channels.update` with the channel's own `expectedVersion`; `enabled` in the
    AI settings is the main switch: a channel set to `auto` sends nothing while it is off. Both are said beside each other.
12. Moving a fact (`knowledge.items.update` with `position`) marks a website fact as **edited**, so the site's next reading leaves it alone.
    `position` counts inside a category, and in every category hand-written facts stand before website facts whatever
    their position. So "up" and "down" move a fact only among facts of the same category and kind. Positions are whole numbers, ties are broken by the fact's id, and equal positions
    are real (a changed category keeps the position). Neighbours with different positions are swapped in two writes; in a run of equal positions as many following facts of the same category
    and kind are renumbered as needed, with the fewest writes. The writes are separate: one that fails (`CONFLICT`) stops the move, reloads the list and says so. Before the move
    the page says how many website facts will be marked as edited.
13. Reading the site: `knowledge_crawl_running`, `knowledge_crawl_limit` (3 a day), one source only. `add` and `crawl` have the
    effect `spend`. While `queued` or `crawling` the page asks again every 5 seconds, only while it is visible, and stops at the end
    or after 30 minutes (`CRAWL_STALE_MINUTES`) of its own waiting or by the source's `updatedAt`, whichever comes first: then "Read the site now" is offered again. The server decides:
    its answer `knowledge_crawl_running` means "still reading". The answer has one number, `pagesFound` (the pages read), and the source's own error code, never a page's.
14. A visitor's list of messages has a body, an author and a time, and **no sign of a file**. A message that is only a file has
    an empty body.
15. A page on another site can never read why it was refused (F-TWEM-1): no refusal has CORS headers, so refused, ended and offline
    look alike and the status `refused` does not occur there. The chat has one text for all of them.
16. The stand-in object store (never in production) signs relative addresses, and the app's origin guard refuses a `PUT` from another
    site. Neither is changed: the guard is security code. The real bucket allows `PUT` from any origin (`docs/HUMAN_TODO.md` 2.11). So a cross-site
    upload does not work by hand in local development; the browser test stands in for the bucket (QU18.11). On a customer's site with a content policy of its own the bucket's address must
    stand under `connect-src`, beside the workspace's address.
17. Every refusal of an upload start (type, name, size, a fourth unfinished file) is the one unreadable refusal. A session holds at most 3 unfinished
    uploads; only a sent message or a failed content check frees a place. A `fileId` that was sent, or whose content check failed, cannot be sent again. An upload link is signed with
    `If-None-Match: *`: bytes that arrived once cannot be put again (412 from the bucket, 409 from the local store).
18. `inbox.test.receive` answers the id of the **message record**; the test lead has the catalog's name for an unknown sender, and no read gives the sender's id.
    The member procedures follow the caller's record rights, not `customize`.
19. Resuming goes through `POST session`; with an ended token the server starts a **new** session, without a name, counted against 10 an hour per address. The client keeps
    the token only, not the start form, and polls every 3 seconds while "visible".
20. Vite answers CORS preflights itself, for localhost origins only, before the proxy to the API: in development and the browser tests a call from another site never arrives.
21. **For whom the AI acts** (`leadIsTheirs`, `tenant.inbox_messages.sender_proven`, main 3dc414200). A waiting message marked `automated` (its receiving server calls the sender forged) gets no automatic
    turn, neither draft nor answer; the members are notified, and the AI goes on after a member answered. The AI reads, offers, books or cancels meetings only while the lead is that one person's alone, nothing waiting is marked, and
    on email every waiting message has a proven sender. **An email address is never proof**: only the receiving provider's own DMARC statement is, which is believed for some providers only. A website visitor who typed an address is not
    taken for its person. **No answer of the API shows this state** for a lead, a message or a channel: the AI replies page explains the rule in words, and a field for it would be a step of its own in another track.
22. `draft` prepares a draft and may name free times; `auto` answers by itself and may, with `schedule.core` and scheduling set up, offer, book and cancel meetings. A stop word silences the AI for whoever sends it; by email a start word counts only from a proven sender.
23. With `knowledge.core` the AI always has the core facts: the pinned ones and those of `CORE_CATEGORIES` (services, service area, hours, licenses, warranties, financing), at most 60; every other fact it looks up when a question needs it.
    A fact's origin is `manual`, `website` or `import`; what is not `website` counts as hand-written in the order. There is still one kind of source, a website, and no new setting of the knowledge base.
24. `playbook.trade` chooses the playbook: with `knowledge.playbooks` the one published for the trade, else a built-in one, which holds no prices. So `usePriceNorms` has an effect only with a published playbook.
    Showing and replacing the playbook's sections (`knowledge.playbook.get`, `.override`, `.reset`) is a row of TKNW2, not of this track.

## 4. Requirements

### Settings pages

- **QU18.1 Is the inbox ready.** At the top of `/settings/channels`: ready; not connected, with the missing types and fields
  in words and "Connect the inbox"; or no longer fitting, with "Connect again". The button is disabled while issues that binding cannot solve stand.
- **QU18.2 The list of channels.** Name, kind with an icon and the word, state in words (`active`, `paused`, `error`,
  `disabled`, `unverified`), last good contact, last error in words from the catalog (an unknown code gives a general sentence with the
  code), AI mode when `inbox.ai.reply` is on. "Add a channel" offers the kinds that are on. Pause, resume, switch off, test,
  remove with a confirmation that names what is lost. On the phone the rows become cards.
- **QU18.3 Mailbox.** Form in a drawer (board 25): name, address, sender name, IMAP and SMTP host, port, user, two passwords. After
  saving, the state of the proof in words with "Check now" and "Send again" (one procedure, `verify`).
- **QU18.4 Test channel and its console.** Create with a secret the page makes (`crypto.getRandomValues`), shown once with a copy button.
  Console: "from" and a text, sent with `inbox.test.receive`. The answered `messageId` is read with `records.get` (type and field ids from the
  `bindings` of `inbox.settings.get`) until the record is there, for at most 60 seconds; its conversation is then listed with `inbox.messages.list`, asked again every
  3 seconds while visible. It says that the messages create real leads, and has a sentence of its own for an administrator whose role may not read leads or messages.
  `invalid_from` and `invalid_text` stand at the console's two fields.
- **QU18.5 WhatsApp, Messenger, Instagram.** One drawer per kind: account ids, token write-only, then fact 6. "New token"
  updates the connection only. Without `connectors.core` the kinds are listed as not available with one sentence why.
- **QU18.6 WhatsApp templates.** On the channel: name, language, status, category, rejection reason, text; "Sync now".
- **QU18.7 Website chat channel.** Allowed sites as a list, greeting, fact 8's button, and the snippet with a copy button:
  `<script async src="<origin>/widget/v1/chat.js" data-key="wpk_..." data-title="<company>" data-color="#rrggbb"></script>`.
  `<origin>` is the workspace's platform address: `inbox.settings.get` answers one more field, `origin`, filled by `tenantOrigin(tenantId)` of
  `packages/server/src/domain.ts` (the client cannot work it out on a custom domain). It is the caller's own workspace address, for `customize` only;
  the isolation and matrix cases of that procedure cover it. Beside the snippet stands what to look at when the chat does not connect: the allowed sites, with and without
  `www.`, and that the site's own content policy must allow this address for scripts and connections, and the file store's address under `connect-src` when visitors are to send files. Title and colour are attributes of the snippet, never read
  from the server. Every value is escaped for an HTML attribute by one tested function.
- **QU18.12 AI replies** at `/settings/ai-replies`, tabs: *On and off* (main switch; mode per channel with what each mode means, saved at once on its own row, outside the page's "Save"),
  *Your business* (name, description, languages, time zone, trade, price norms, prices), *Manner* (persona, disclosure). Beside the modes it says in words for whom the AI acts (facts 21 and 22), beside the trade what it chooses (fact 24).
- **QU18.13** the same page, tabs *Opening hours* (week, up to 4 intervals a day, holidays, what happens after hours), *Limits* (topics to avoid, competitors,
  advice, unknown answers, link domains, extra rules), *Hand-over* (triggers, high value, message, automatic return), *More*
  (waits, number of replies, stop and start words, the remaining keys). Every key of `inboxAiSettingsSchema` can be edited or is kept unchanged; a test
  compares the form's keys with the schema's. One "Save" for everything of `inbox.ai.settings.set`, a sign of unsaved changes, an issue shown at its field and its tab.
- **QU18.14 Knowledge** at `/settings/knowledge`: facts by category; add, edit, archive, restore, pin, up and down; a website
  fact shows its quote and a link to its page (`https:` only, `rel="noopener noreferrer"`); "edited by a person" where it is. It says which facts the AI always has and which it looks up (fact 23).
- **QU18.15** *Website*: address, "Read the site now", state, last run, pages, error in words, remove with what it archives.
  *Try a question*: up to 500 characters, "Facts found for this question", best first, with the sentence that pinned and basic facts are always given to the AI as well;
  "nothing found" is worded so that it does not read as "the AI knows nothing". Without `knowledge.crawl` the website part is left out.

### The chat on the company's website

- **QU18.8 The chat.** A new package `@erp/inbox-widget-chat` (browser code, no framework) that depends on `@erp/inbox-widget-client`
  only. Bubble; panel with the title; start form (name required, e-mail and phone offered as optional "so that we can answer you
  if you leave"); greeting; messages with time and who wrote (you, the team, the assistant); a field that sends with Enter and makes a new line with
  Shift and Enter; "sending", "not sent" with retry and discard; reconnecting, one text for "we cannot connect right now" (fact 15), limited with the wait. **No session is
  made before the visitor presses start.** For this `@erp/inbox-widget-client` gains `hasStoredSession()` and a `peek()` that only does `GET messages` with the stored
  token and never `POST session`: on load, and only with a stored token, one peek shows an unread mark (the list's opaque cursor up to which messages were seen is kept in the client's own storage entry beside the token, written only when the list has caught up);
  if it fails there is no mark. Whenever a start or a recovery answers a session that was not resumed and no name is in memory, the form is shown before the next message goes out
  (option `nameRequired`, status `profile`).
  The client counts as visible only while the panel is open **and** the document is visible; a test counts the calls of a closed chat (none after the peek when it was not started in this page view; one every 30 seconds when it was). The assistant is named as an assistant. "By Vanyre" is not shown (first cut, question 8: only the customer's name).
  - It lives in a shadow root, takes nothing from the page's styles and changes nothing of the page outside its own element; its
    styles use `adoptedStyleSheets`, so a page with a strict style policy still shows it. Text enters only as `textContent`:
    no `innerHTML`, no link made out of a message.
  - Keyboard and screen reader: dialog role, focus goes in and returns, Escape closes, new messages are announced politely, contrast 4.5:1 for any
    `data-color` (the text colour is worked out), reduced motion respected. Right-to-left by the page's `lang` or `dir`. Full screen below 480 px.
  - Texts in a catalog of its own (`locales/en.json` in the package, inside the script); its default colours are taken from the
    design pack at build time by `tools/build`, not written by hand and not by a runtime import.
- **QU18.9 Files.** `@erp/inbox-widget-client` gains `sendFile`: hash, `uploadStart`, `PUT` to the signed address with exactly the given headers and
  without credentials (the address resolved against `baseUrl`), then the message with `fileId`. Type, extension and size are checked **before** any call against a copy of the server's
  `ATTACHMENT_TYPES` and limit (`packages/server/src/files/detect.ts`), which the shared contract test compares with the server's. Rules of its own: a retry uses the same `fileId` and link until
  `expiresAt` and asks for a new one only after that; on a retry 412 or 409 from the `PUT` counts as stored; after a refused message the first retry sends the message alone, and if that is refused too
  or the session is a new one, the next retry starts a new upload; a file whose message answer was lost shows "not known whether it was sent" and is never matched by an empty body;
  the `PUT` has its own time limit (2 minutes) and can be stopped; after three unfinished uploads the chat says that no more files can be sent in this conversation. The shared contract
  cases run on the fake server and on the real routes. The chat: pick or paste one file, up to the server's size, its name while
  it is sent, "File sent" where a listed message has an empty body (fact 14). A type that is not taken is said at once; every refusal of the server is "could not be sent".
- **QU18.10 The served script.** `/widget/v1/chat.js` is a **static file** of the client app (emitted by its build, served by the
  development server too), no route of the server: it holds the same bytes for every host and reads no cookie. Cache one hour, `X-Content-Type-Options: nosniff`,
  `Cross-Origin-Resource-Policy: cross-origin`, on exactly this path. The hosting's rewrite to `/index.html` leaves `/widget/` out, so a missing file there is a 404 and never the app's page. `v1` changes only when an embedded page would break. It is left out of the
  service worker's list, so nobody who signs in downloads it. Limit KW3: at most 15,360 bytes gzipped, client included.
- **QU18.11 On a second site.** The built script on a page of another origin in a real browser: start, send, the team's reply,
  a file, an ended session, 429. For it the development server leaves CORS to the API (`server.cors: false` in `tools/dev/vite-app.mjs`, with a test that a preflight from another
  site gets the API's own answer). The one `PUT` is taken by Playwright, forwarded without `Origin` and answered with the bucket's CORS headers. No guard of the server is changed.

### Everywhere

- **QU18.16** Loading, empty, error and no-permission states; phone width; keyboard; `pnpm test:a11y`. Texts from the catalog, in one new
  namespace `channels` for the three pages; colours from tokens; `start` and `end`. A double press sends once. A form that holds a secret drops it when it closes.
- **QU18.17** The three pages and their entries are named in one file, so that moving to TUI01's shell is one change (section 7).

## 5. Anonymous visitors (point C of the task)

What a visitor can call stays exactly TINB2's three calls; their bodies, answers and limits do not change. New for the public is only a static
script. It is a step of its own (`TUI18` "served script"), followed by a step with its
isolation test and an independent review that did not see the work:

- the import graph of the built script (esbuild's metafile) holds only `packages/inbox-widget-chat` and `packages/inbox-widget-client`;
- the bytes hold no session cookie name, no `/api/rpc`, no source map, no environment value; they are equal on two workspaces' hosts;
- the script sends no credentials (`credentials: 'omit'`), and none to the signed upload address either, reads no storage key but the client's own, and keeps nothing there but the token and the opaque cursor;
- a visitor of workspace A with A's token gets nothing from B's key, and an origin that is not on the list gets the one refusal: TINB2's attack cases, run again through the built script. These cases stand in the isolation suite
  (`packages/server/test/isolation/chat-script.test.ts`), so K1 counts them, and the self-test of K1 is run whole once when the file joins.

The reviews of these two steps, of the step that adds the field `origin` (QU18.7) and of the hardening step when it changes served files or a chat package run on Opus at `high` (chain C uses no Fable),
each with its line in `autobuild/FABLE_OWED.md` for the second look by COORDINATION section 13.

## 6. Files this track owns

`apps/client/src/views/settings/inbox-setup/**` (pages, forms, `routes.tsx`), `packages/inbox-widget-chat/**`,
`packages/inbox-widget-client/**` (its `package.json` too), `tools/build/widget.mjs`, `tools/build/chat-plugin.mjs` and their tests, `apps/client/test/inbox-setup/**`,
`packages/server/test/isolation/chat-script.test.ts`, `tools/build/test/chat-bytes.test.ts`, `e2e/channels.spec.ts`, `e2e/website-chat.spec.ts`, `e2e/a11y/channels.spec.ts`, `e2e/pwa/widget-script.spec.ts`.

One small entry each, nothing else: `apps/client/src/router.tsx` (the routes of `routes.tsx`), `packages/i18n/src/init.ts` and `locales/*.json`
(namespace `channels`), `apps/client/vite.config.ts` (emit and serve the script, leave it out of the precache list),
`apps/client/vercel.json` (headers of `/widget/v1/chat.js`, the one rewrite to `/index.html`), `tools/build/preview-client.mjs` (CORS left to the API), `tools/dev/vite-app.mjs` (CORS left to the API), `packages/api-contract/src/contract/inbox.ts` (the field `origin`), the procedure, isolation and matrix tests of `inbox.settings.get`, its row in `docs/ARCHITECTURE.md`,
`packages/server/src/procedures/inbox.ts` (that field, the shell entries; TUI17 adds there too) and `knowledge.ts` (the shell entry), `packages/i18n/test/i18n.test.ts` (the namespace),
`.dependency-cruiser.cjs` (folder list, `allowed`, the exceptions for `script-sdk`, the packages no app imports), `tools/kpi/k1-selftest.mjs` (an entry for `chat-script.test.ts` when the self-test asks for it), `tools/checks/layout.mjs`, `tools/checks/literal-text.mjs` and `tools/checks/design-colors.mjs` with fixtures (the new package), `pnpm-lock.yaml`, `tools/seed/index.mjs` (features of one test workspace; TUI06, TUI09 and TUI17 add there too: keep all sides).

Never touched: `packages/ui/**`, `apps/client/src/views/shell.tsx`, `packages/ui/src/styles.css`, `packages/blocks/**`,
`packages/runtime/**`, `connections.tsx` (TUI06), the conversation's blocks and `/settings/scheduling` (TUI17).

## 7. Borders with the other screen tracks

- **TUI17.** The AI's state inside a conversation, drafts, take-over, the reply box, the template picker and files in a conversation are there. Here: the AI's
  settings, channels, "Connect the inbox", the test console. The console shows a conversation only as plain lines.
- **TUI01.** Three Settings entries, all with grant `customize`: `/settings/channels` (label `channels:menu.channels`, feature `inbox.core`),
  `/settings/ai-replies` (`channels:menu.ai`, `inbox.ai.reply`), `/settings/knowledge` (`channels:menu.knowledge`, `knowledge.core`). This track registers them itself with
  `registerShellEntries` in `procedures/inbox.ts` and `procedures/knowledge.ts` and moves its routes to `apps/client/src/screens/` once TUI01's part A
  is in main (at the closing merge, or a follow-up of a few lines): entries and screen files together, since that shell opens a screen file for nobody while its entry is missing.
  All `place: 'settings'`; key, icon, order: `channels`, `messages-square`, 92; `ai-replies`, `bot`, 94; `knowledge`, `book-open`, 96 (Connections is 90). The interface is on `claude/final-build-tui01`, not in main (23 December 2026);
  its tests in `packages/server/test/shell/` check every entry, and `routes.test.tsx` of this track changes with the move. Until then the pages are reached by address and link to each other. Nothing else is needed from the shell.
- **TUI06** owns `connections.tsx` and the look of the Connections page. It also builds shared parts in `apps/client/src/views/settings/parts/`; this track's own are in `inbox-setup/parts/`, and the
  integrating step lists which set stays once both are merged.
- **TUI17 and the test workspace.** Both tracks use acme; TUI17 seeds it with a bound inbox, a test channel and leads. This track's browser tests find rows by their own names and remove what they made;
  after the merge the browser tests of both run together once.

## 8. KPIs

| KPI | Target | How |
| --- | --- | --- |
| KW3 the chat script | at most 15,360 bytes gzipped, client included | `pnpm build:widget` |
| Client alone | at most 8,000 bytes gzipped after `sendFile`; the whole script at most 12,500 after the panel and 14,000 after accessibility (budgets of the steps, KW3 stays the limit) | `pnpm build:widget` |
| KW1 client | every contract case on the fake and the real routes, `sendFile` included | `pnpm test packages/inbox-widget-client packages/server/test/inbox/widget/client-contract.test.ts` |
| Browser time (order 109) | at most 40 s added, measured, in every report from the browser step on | the sum of Playwright's own times in its JSON report of the three new files, by the gate |
| K1, K2 | 0 leaks, `chat-script.test.ts` counted; 100 % | `pnpm kpi:k1` (configuration `tools/kpi/k1.vitest.config.ts`), `pnpm kpi:k2`; `pnpm kpi:k1:selftest --whole` once, in the step that adds the file |
| K6 | first load at most 1 kB above the 345.52 kB measured at main 4cdcc8344, the second merge of 25 December 2026 (`pnpm bundle:report`) | `pnpm kpi:k6` |

## 9. Where the first cut is corrected

- **The verify token and the webhook address are not shown.** Row 345 wants them "to copy into Meta". The code has one webhook of the platform's
  own Meta app for all companies (`META_WEBHOOK_VERIFY_TOKEN`, a secret of the deployment): a company has nothing to copy, and
  showing it would give a platform secret to every admin.
- "Key rotation" renews the secret, not the public key (fact 8).
- "Reorder" is up and down inside a category and kind (fact 12).
- 13 steps become more: the shared parts, the client's upload and peek, the development server, browser tests, review and acceptance were not counted.
- A file a visitor sent earlier shows as "File sent" without its name after a reload: a name would change what an anonymous visitor
  can read. Not built; recorded in `docs/DECISIONS.md`.

## 10. Decided by default (each gets its line in docs/DECISIONS.md)

- **D1** Three pages, not one. **D2** The script is a static file, so serving it cannot reach tenant data. **D3** Name required, e-mail and phone optional.
  **D4** The company's admin sets all of the AI's behaviour (first cut, question 6). **D5** Only the company's name on the chat (question 8).
  **D6** English only for the chat's own texts until TF14 and TUI21 bring languages; the direction already follows the page.
  **D7** Default texts of the AI settings (persona, hand-over) are the server's stored English texts and are shown as they are, editable.

## 11. Browser tests

`e2e/channels.spec.ts`, one test: one journey, one sign-in: a test channel, a message in the console, a website chat channel with its snippet, an AI setting, a fact and a question. "Connect the inbox" is proven
on the component only, since acme's inbox is bound by the test or by TUI17's seed.
`e2e/website-chat.spec.ts`, four tests: the script on a second origin (QU18.11) with a message and its answer; a file; the ended session and 429 by answers the test controls, so nothing waits for a clock; a site that is not on the list.
`e2e/pwa/widget-script.spec.ts` (`pnpm test:pwa`): the served script on the production build.
`e2e/a11y/channels.spec.ts`, one test: five scans in one signed-in journey: the channels list, one drawer, one tab of the AI page, the knowledge page, the open chat. No fixed waits. Everything else (each error code, the mailbox, Meta) is tested on the component
with the API faked. The stack runs with `APP_ENV=development`, where only `https://` origins are allowed: the second site is an `https://` page answered by Playwright. **The first step of the track proves that such a page can load a script from and call the local stack** (the installed Chromium may
ask for the permission `local-network-access`: grant it in the test; if that is not enough, route the API's host through Playwright).

## 12. Steps (`autobuild/plan.json`)

S01 the second-site proof and the development server's CORS; S02 shared parts, namespace, routes, readiness; S03 the list of channels; S04 mailbox; S05 test channel and console; S06 Meta channels and WhatsApp templates;
S07 the field `origin`, website channel and snippet; S08 AI replies: form model, on and off, manner; S09 your business and opening hours; S10 limits, hand-over, the rest; S11 knowledge facts; S12 website source and question;
S13 client: peek and stored session; S14 client: `sendFile`; S15 the chat: package, build, checks, bubble; S16 panel, form, messages; S17 keyboard, screen reader, colour, direction, phone; S18 files in the chat; S19 the served script;
S20 its isolation test; S21 browser tests and accessibility; S22 integrate; S23 hardening of the public code by an agent that did not build it; S24 acceptance; S25 documents. Every step has an independent review.

## 13. Out of scope

The conversation itself, a reply with a file, scheduling, notifications, push instead of polling, more languages of the chat, Embedded Signup of Meta, more than one website source,
a sign in the inbox that a sender is not proven (no answer of the API says it), the playbook of the trade by section (TKNW2's row).

## 14. Corrections found while planning (worked into the sections above)

1. `registerShellEntries` is not in main yet: S22 uses it only if it is in this branch by then, else it is owed at closing (section 7).
2. `tenantOrigin` answers `https://` without a port, so a copied snippet does not load on a local stack: the chat takes the address of the API from its own `src`.
3. The unread mark needs the list's opaque cursor, not a message id (the server lists oldest first, 100 at a time). It is kept beside the token. The test
   "attack-storage: only the token is ever stored" then expects exactly the token and that cursor, and still no name, address or message text.
4. The client gains an opt-in `nameRequired` and a status `profile`, so that a new session without a name asks for the form before the next message.
5. "A closed chat makes no calls after the peek" holds for a chat that was not started in that page view; a started one asks every 30 seconds while closed.
6. The literal-text check gets a real rule for the plain-TypeScript chat, with a fixture. More shared files than first listed: section 6.
7. Found by the critics of the plan: Test works for Meta kinds too (fact 7); moves with equal positions (fact 12); retries of an upload (fact 17, QU18.9); the file store in a site's content policy (fact 16, QU18.7);
   the rewrite and the headers of the script (QU18.10); the parts an entry needs (section 7).
8. After merging main 3dc414200 (24 December 2026): facts 21 to 24 are new, facts 10 and 13 corrected; the tenant cases of the chat script stand in the isolation suite (K1 has a configuration and lists of its own);
   the new package takes four places in `.dependency-cruiser.cjs`; `pnpm lint` refuses a test promise that is neither awaited nor returned, but does not see Playwright's own; the client package will get a second user, the chat of the hosted sites
   (TWS17), so its entry `.` and its default behaviour stay; `packages/server/src/routes/sso.ts` has another `tenantOrigin`, of the request's host, which the snippet never uses.
