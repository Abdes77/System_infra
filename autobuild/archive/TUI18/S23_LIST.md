# TUI18S23: reading before the hardening step

Read only, at 01d09ca89. Nothing was run. **Every entry is a suspicion until its test shows it.** Test titles were read as titles; only a few bodies were opened.
Paths: `client/` = packages/inbox-widget-client/src, `chat/` = packages/inbox-widget-chat/src, `srv/` = packages/server/src, `setup/` = apps/client/src/views/settings/inbox-setup.
Known already and not repeated: S20's `Defects:`, the finding of S20's review (`look`), L1 to L4, S17's end-of-list sign, S18A's file told behind the name form.
"Server" = not repaired in S23: run the case, then `autobuild/FINDINGS.md`.

## Entries, by likely value

**1. A page that swaps its `body` leaves the old chat running (Turbo and similar; also a MutationObserver that removes the host). Medium, honest visitor.**
Code: `chat/mount.ts:426-430` puts listeners on document and window and never takes them off; nobody calls `client.stop`. `chat/entry.ts:36` looks only for the element, so a script run again after the swap mounts a second chat beside the first client. Each navigation adds one more client, set of listeners and timers. If the panel was open, the removed chat stays "visible" (`see`, mount.ts:390): it asks every 3 s and writes `seen` (`client/client.ts:609`), so the new bubble shows no mark for a reply nobody saw. With the tag in `head` no script runs again: the chat is gone and its calls go on.
Test (`start.test.ts`, built script and fake server): start a conversation, open the panel, replace `body`, load again, five times. Count `GET messages` in a minute: at most one client's number. One reply after the swap: the new bubble has the mark. Second case: host removed, nothing loaded again: no call after the next pause.

**2. `meta-flow.ts` goes on under the next person's session. Medium; the brief names it.**
Code: calls after an await: the second `create` after `key_taken`, which carries the first person's token (`setup/meta/meta-flow.ts:227-230`); `find`, `change` (269-279); `addChannel` (324); `isThere` (329); and `remove` in `giveUp` (347). When the shell redraws, the unmount calls `cancel` (`MetaForm.tsx:125-134`), so `addChannel` is stopped but **`remove` is sent as the second person**. Before `me` is read again nothing stops `addChannel` either. No setup test drives this flow over a change of person (`late-answers.test.tsx` has the moving of a fact).
Test (`late-answers.test.tsx`, its `holding` and `leave()`): (a) hold `connections.create`, leave, release: no `inbox.channels.create`, no `connections.remove`; (b) refuse the held create with `key_taken`: one create only; (c) change `me` without unmounting: the same; (d) hold `inbox.channels.create`, leave, fail it with 503: no `channels.list` from the flow.
For the repair: stopping also stops the clean-up, so a connection of the first person may stay. Say so in the report.

**3. Ten new sessions an hour are per whole IPv6 address, not per /64. Medium to high. Server.**
Code: `srv/inbox/widget/service.ts:433-436` hashes the address as it came; the limiter in memory uses `addressKey` (/64, `srv/middleware/route-limiter.ts:107,208`). One subscriber has 2^64 addresses, so only 20 calls a minute per process remain: about 1,200 sessions an hour per process instead of 10, each with 30 messages a minute, a new lead and AI work.
Test (`routes.test.ts` or `service.test.ts`): 11 starts from 11 addresses of one /64: the 11th is limited (expected), ok (suspected). Control: another /64 is ok.

**4. The message path has no limit before the token is proven, and lists have none at all. Medium. Server.**
Code: only `/session` is in `OPEN_ROUTE_LIMITS` (route-limiter.ts:181-189). Its comment says the database counters bound polling, but `limits.ts` counts sessions and messages only. A forged token that names a real tenant and channel (both ids are readable in any visitor's own token) costs `tenant_runtime`, the channel, the route, a secret box and an HMAC per call (`service.ts:300-312`). A real token lists without end.
Test: 1,000 lists with one good token in a minute, and 1,000 with a forged signature: no 429 in either; count the queries of one forged call.

**5. Anyone behind an address can shut out everybody else behind it, on every workspace. Medium. Server.**
Code: `/session` counts 20 calls a minute per address with no `keyByHost`, for every method and before the body is read, so preflights and garbage count (route-limiter.ts:185, 199-215; `srv/app.ts:262`). That 429 has no CORS headers, so a page reads "no connection" and shows no waiting time.
Test (real app, two tenants): 20 garbage POSTs from X to A's host, then an honest start from X on B's host: expected 200, suspected 429 without `access-control-allow-origin`.

**6. The office of 50. Medium, honest visitors. Behaviour to write down, partly server.**
By reading: a first start costs a preflight and a POST, so about 10 starts a minute per address; the rest see "no connection". The 11th new visitor in an hour gets a countdown of up to an hour. A session that ends during a conversation without a name in memory costs two of the ten (`client/client.ts:5-8`). After an outage every open tab makes a session check: 50 tabs are about 100 calls against 20 a minute, and new visitors cannot start meanwhile.
Test (client world, limiter of the real app): 50 pages, one address, all start in one minute; then all live, server down for 30 s and back. Record how many are live after 1, 5 and 10 minutes, and what the others read.

**7. Three given-up files block files for the whole session. Medium, honest visitor. Client and server.**
Code: places are freed only when sent or `failed` through the session (`service.ts:541-548, 698-706`). The sweep sets an abandoned upload to `failed` after 24 h (`srv/jobs/file-jobs.ts:392-401`) and never touches `pending_files`; no other code removes from it. The session slides on, so the place stays taken. The client counts per page view only (`client/upload.ts:71, 86`): after a reload, or with a second tab, the fourth file is refused by the server and shown as "not sent" with a "Try again" that can never work.
Test: chat: cancel three files during the PUT, reload, send a fourth: expect the words for too many files. Server: three starts, set `created_at` back 25 h, run the sweep, resume, start: 200 expected, refusal suspected.

**8. Two conversations of one browser: one tab writes its place into the other's entry. Low to medium.**
Code: `store.see(cursor)` keeps whatever token is stored (`client/store.ts:98-101`), and `takeList` calls it without asking whether that token is its own (`client/client.ts:609`; `setVisible` does compare, line 893). Happens when storage was cleared under way and a second tab began anew, or two tabs start at once. The cursor is a time, so a later one hides an earlier reply of the other conversation from the mark. No words cross.
Test (`peek.test.ts`): tab 1 live, clear the storage, tab 2 starts with a name and closes; a reply comes in conversation 2, then one in conversation 1, which tab 1 shows; a new page's `peek` must say unread. Existing cases have one session in both tabs.

**9. A shared computer shows the visitor before. Low to medium, product decision.**
Code: the token lies in `localStorage`, lives 24 h and slides; the chat has no "end this conversation". The next person at a hotel or shop computer opens the panel and reads it. If the look fails once (a lost call is enough), they get the **form**, type their own name, and `start` still offers the stored token (`client/client.ts:457-458`): they land in the other person's conversation, and the team sees their words under the other name.
Test: store a session of visitor 1, fail one list, open, fill the form as visitor 2. Today: `resumed`, visitor 1's words on screen.

**10. What was typed in the form is dropped without a word when the session resumes. Low to medium, honest visitor.**
Code: same path as 9. The server stores the details only with a new session; the client says so (`profileTaken`, client.ts:804-806), but `chat/mount.ts:297-299` reads only `greeting` and `resumed`.
Test: as 9 with one person and a corrected e-mail: the chat says that it was not taken, or the report states it as accepted.

**11. A flapping network reaches the session limit by itself. Low to medium.**
Code: every `online` or `visibilitychange` calls `setVisible(true)` (mount.ts:426-427), which hurries a check, at most one per 3 s (`client/pace.ts:14`, client.ts:554-564): 20 a minute, exactly the limit, before preflights and other tabs. Then the 429 is unreadable and all others behind the address wait too. Covered so far: one check per 3 s, for one page.
Test: one hour, `online` every 2 s, network up and down in turns, two tabs, real limiter: count `/session` calls per minute, OPTIONS included; under 20 expected.

**12. The log for screen readers grows as long as the panel is open. Low.**
Code: `chat/announce.ts:46, 53` add a `p` per message and per word about a file; only closing the panel clears it (67). The repair of S20's defect touches the same place, so do both together.
Test: panel open for an hour with a reply a minute and a file that fails and is retried: `[role=log]` children stay under a bound. In the same run count listeners, live timers and nodes at minute 5 and 60 without new messages: equal.

**13. After a 429 the rest of the queue is still sent, call by call. Low.**
Code: `post` fails the one message and `next` sends the following at once (client.ts:690-695, 729-733). 40 texts written offline: 30 go, 10 more calls are refused, each "not sent".
Test: 40 sends while offline, then online: calls after the first 429. Decide whether they should wait.

**14. One stranger can use up the chat's AI for the day. Low to medium. Server.**
Code: the website chats share half of the workspace's daily AI requests (`WIDGET_AI_SHARE`, `srv/inbox/limits.ts:11`). That protects the other channels, not other visitors. The counter is one per workspace (`srv/inbox/ai/model.ts:116-123`), none per address or conversation there; I did not read the reply job. Worse with 3.
Test: small `limits.aiRequests`, one address uses its ten sessions; another address then writes: does the AI answer?

**15. A file of the same size but other bytes on a retry. Low.**
Code: bytes are read again for each attempt, but hashed only without a link (`client/upload.ts:91-97`); only the size is compared. The store then refuses the PUT, and each retry uses the same link until it ends, 10 minutes later. Not a way in: the server compares the stored hash (`srv/files/complete.ts`).
Test: first PUT lost, bytes changed with equal length, retry: `invalid_input` or a new start, not a second PUT with the old hash.

**16. File names are spoken with their control characters. Low.**
Code: `addName` strips them, but `say` gets the raw name (`chat/mount.ts:122, 133`, `talk.ts:105`, `attach.ts:91`).
Test: choose, send and fail a file with U+202E and a line break in its name: no such character in `[role=log]`.

**17. `snippetOf` to `entry.ts` is not proven in one go. Low, missing test.**
Both halves are tested apart (`snippet.test.ts`, `tag.test.ts`). Case: the 20 hostile titles, colours in both cases and a 60-unit emoji title through `snippetOf`, parsed as HTML, loaded in `openPage`: title, colour, key and API address are what went in.

**18. Built-ins replaced by the page before the script loads. Low, missing test.**
Covered: a page whose `Object.prototype` answers, built-ins unchanged, a broken built-in in `peek`. Not found: `Array.prototype`, `JSON`, `fetch`, `Promise`, `attachShadow`, `adoptedStyleSheets` and `EventTarget`, each one throwing and each one lying. By reading: `mount` makes its sheet before it touches the page, but a throwing `attachShadow` comes after the client exists; nothing is added yet, so only the warning is expected. A lying `fetch` or `Promise` may leave "Connecting" for ever.
Test: a table over these names: at most one warning, no uncaught error, the page's own click still works. To state in the report: the root is open, and the page can read everything typed there.

**19. 100 tabs, and a tab asleep for a day. Low.**
By reading: 100 hidden tabs are 200 lists a minute, with no limit on them (see 4). After an outage: 100 session checks (see 6). After a day each tab renews once, and the first good answer stores a token the others then offer.
Test: 100 pages on one storage, asleep for 25 h, awake together, with a name: how many **new** sessions? One is expected; up to ten are suspected, because all offer the dead token before any answer (`check`, client.ts:496-497), and then the hour's ten are gone.

**20. A long history draws slowly. Low.**
Code: `chat/talk.ts:147-153` reads `list.children[i]` after each insert, and every publish sorts and copies the whole list. The client's 10,000 items are covered, the drawing is not.
Test: 10,000 messages into `talk.show`: note the time, and that a poll without news adds no node.

**21. Secrets: one sweep over all four forms. Low, missing test.**
Covered: gone from the page and the mutation cache on closing, also while sending (`parts.test.tsx`), per form in the mailbox, Meta and test channel files. Not found: query cache, storages, console, URLs and error texts together, and after a change of person. By reading I found no leak.
Test: each form with a marker as its secret, refused, then closed; search the DOM with input values, both caches, both storages, console and request URLs. Then the same with `leave()` while the call is held.

## Coverage by group

| Group | Covered already (examples of titles) | Open |
|---|---|---|
| Hostile page | "a page whose Object.prototype answers for every short name…", "its own DOM, globals and built-ins are the same…", "a second copy…: one chat, one warning", "before there is a body", "of its element cannot be changed by the page…" | 1, 18; in a frame, `document.write` |
| Hostile answer | "attack-answers: 10,000 items…", "…a cursor that moves for ever…", "…a hostile retry-after…", "attack-markup…", "attack-file: an address of another scheme…", hostile.test.ts | 20; a greeting of 1 MB (the server caps it at 500; drawn as text) |
| Load | "attack-flood…" (5), "clock-jump…" (2), "renew: 48 hours…", "answers 429 with retry-after past 10…" | 3, 4, 5, 6, 11, 13, 14, 19 |
| Files | "put: …412…", "message: refused twice…", "cancel: …" (9), "marks that turn the writing are left out", "refuses a fileId of another session…" | 7, 15, 16 |
| Two tabs, two sites | "storage-scope: two sites have two conversations", "other-tab…" (2), attacks 8 and 9 through the script, "attack-revoked-early: a key rotated twice…", "a storage emptied while the page runs…" | 8, 9, 10 |
| Snippet, attributes | snippet.test.ts (20 titles), tag.test.ts, "is the origin of the script, whatever the attributes say" | 17 |
| Secrets | "attack-token-visible…", "attack-file: the address is in no error…", "is gone from the page and the mutation cache…", "the passwords after closing" | 2, 21 |
| Keyboard, memory | focus.test.ts, "the whole way by keyboard", "a button that is switched off does not lose the focus" | 1, 12 |

## Looked for and not found, by reading

- One visitor reading another's words, or another tenant's, over the routes: `authed` ties token, channel, key route, origin and session row; `conversationOf` goes by the session's own visitor id; `ingest.ts` finds a chat's thread by identity, not by lead. Somebody who types another person's e-mail gets that lead for the members, not its words; `lead-scope.ts` keeps the AI to the visitor alone. The one way found is a shared browser (9).
- `clientIp` takes the entry the proxy wrote. A wrong `TRUSTED_PROXY_HOPS` would break that; that is hosting.
- `vercel.json`, `widget.mjs`, `chat-plugin.mjs`: nothing beyond L3.
- `WebsiteForm.tsx`, `Snippet.tsx`, `MailboxForm.tsx`, `TestChannelForm.tsx`, `TestConsole.tsx`: one call per press; nothing found beyond 17 and 21. The message bodies in the console are drawn as text.
- Not read: the last part of `WebsiteForm.tsx`, `VerifyState.tsx`, `chat.css`, the AI reply job.
