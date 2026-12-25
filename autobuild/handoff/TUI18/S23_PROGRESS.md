# TUI18S23: where the work stands (25 December 2026, 20:50 UTC)

For whoever goes on. The step is **not done**: one full `pnpm verify` and the report are missing. No repair is half done, every planted fault is out, no server runs, nothing is committed.

## What is left, in this order

1. `git status` must show the files under "Files changed" (the work lies in the working tree only).
2. `pg_ctlcluster 16 main start`, then `pnpm verify > .tmp/TUI18S23-verify.log 2>&1` alone, in the background (1,400 to 2,500 s).
   It was started twice and stopped by hand both times: once at 102 s to correct a line in `docs/DECISIONS.md`, once after ten minutes because of the account's limit. In the second, typecheck of that stage, lint and check were ok and the tests had shown no failure in the log up to the stop. That is not a result. One lone rerun of a red test is allowed; list in `autobuild/specs/TUI18/KNOWN_FLAKY.md`.
3. Write `autobuild/reports/TUI18S23.md`: the first line is the status, then the part "Draft of the report" below with its headings one level up, and in place of the open line `Verify: exit 0 in <s> s`. Take this file's own headings out.
4. If anything in the files of the tree is changed before that, run again what covers it: the plan's test line, `pnpm build:widget`, the browser run.

## Not done by the builder

- The independent review of the step (the orchestrator starts it after the report).
- `pnpm test:a11y` as a whole: only `e2e/a11y/channels.spec.ts` ran.

## State of the list, in short

| | |
|---|---|
| S20's defect | repaired, case in `chat-script.test.ts` |
| finding of S20's review | proven, server's, in `autobuild/FINDINGS.md`; not repairable in the client |
| S17's end of the list, S18A's file behind the form | repaired |
| L1, L4 (hosting list) | proven, in FINDINGS |
| L2, L3 | untouched by this step, for S25 |
| S23_LIST 1, 2, 8, 12, 16, 18, 19 | proven and repaired |
| S23_LIST 3, 4, 5, 6, 7, 14 | proven, server's, in FINDINGS |
| S23_LIST 9, 10 | proven, left open for the owner, in FINDINGS |
| S23_LIST 11, 15 | refuted (no harm), with cases |
| S23_LIST 13 | seen, accepted, in DECISIONS |
| S23_LIST 17, 20, 21 | only a case was missing; written, no defect (20: about 1.7 s to draw 10,000 once) |
| not begun | none; all eight attack groups have rows |

## Files changed

- Code: `apps/client/src/views/settings/inbox-setup/meta/MetaForm.tsx`; `packages/inbox-widget-chat/src/{announce,entry,mount}.ts`; `packages/inbox-widget-client/src/{client,store,transport}.ts`
- Tests changed: `apps/client/test/inbox-setup/late-answers.test.tsx`; `packages/inbox-widget-chat/test/{announce.test,mount.test,world}.ts`; `packages/inbox-widget-client/test/store.test.ts`; `packages/server/test/isolation/chat-script.test.ts`
- Tests new: `apps/client/test/inbox-setup/secrets-sweep.test.tsx`; `packages/inbox-widget-chat/test/attacks.test.ts`; `packages/inbox-widget-client/test/hardening.test.ts`; `packages/server/test/inbox/widget/no-browser.test.ts`; `tools/build/test/snippet-to-chat.test.ts`
- Documents: nine lines in `autobuild/FINDINGS.md`, one row in `autobuild/FABLE_OWED.md`, eight lines `- TUI18S23:` in `docs/DECISIONS.md`
- `autobuild/state.json` is the orchestrator's change, older than this step.

## Draft of the report

Every result in it was read from a run on the code as it is now, except the open verify line; the numbers of rows 13 (100 tabs), 17, 18, 19, 36 and 37 were measured by hand on the way and have no case.

Built by an agent that built none of S06 to S21. Every defect below was seen red before its repair; what lies in the server was run, not repaired.

Defects: 20 found, 11 repaired, 9 open

None of grade high. The nine open ones are eight in the server and one product question; each is a line in `autobuild/FINDINGS.md` ("TUI18S23", 25 December).

### Done when

1. **Table of attacks**: below, 45 rows, every group of the brief.
2. **Defects line**: above. Repaired, each with a case that was red on the sources of before (`packages/inbox-widget-{chat,client}/src` put back from a copy, the same test files):

| # | Defect | Grade | Repair | Case that failed before |
|---|---|---|---|---|
| R1 | S20: the words of an ended session stay in the log for screen readers | low | `announce.ts`: a list with nothing of before in it empties the log | "TINB2 attack 10 through the script: the words of an ended session are in no part of the panel, …" (`chat-script.test.ts`), "of a conversation that ended under way leave the log when the next one is listed" |
| R2 | S17: the end of the list was guessed from its length, so the first reply after a reload was not told when the history was empty or a full page | low | the client says `whole`; `PAGE` is gone | "after a reload of a conversation with nothing in it yet / exactly one full page / exactly two full pages, what the team writes next is told" |
| R3 | S18A: a file that failed was told while the name form hid the list | low | `mount.ts`: told when the list is back | "that was not sent is not told while the form for the name hides the list, and is told after it" |
| R4 | list 2: connecting WhatsApp or Meta went on under the next person's session, the first person's token included | medium | `MetaForm.tsx`: every call through `ownWork` | six cases in `late-answers.test.tsx`, "connecting WhatsApp, which takes several calls, when somebody else signs in between them" |
| R5 | list 1: a page that swaps its `body` kept the old chat running: calls, listeners, a false "seen" | medium | `mount.ts`: a chat whose element left the page ends | "its body swapped and the script loaded again, five times…", "ends: no call, no timer, no listener left…", "during a countdown: that ends too" |
| R6 | a page cache's copy with our empty element: no chat at all, one warning | medium | `entry.ts`: an element without content is replaced | "a copy of the page with the chat's empty element in it, as a page cache keeps it: the chat is drawn" |
| R7 | list 8: one tab wrote its place into another conversation's entry and hid a reply | low to medium | `store.ts`: a place goes only into an entry of its own conversation | "a storage cleared under way and a second tab that begins anew…", three `store-seen:` cases |
| R8 | list 12: the log grew for ever (5,000 lines after 10,000 messages, 70 in 70 minutes) | low | the last 50 lines | "without news nothing grows; with a reply a minute the log…", "10,000 messages, markup in each…" |
| R9 | list 16: file names were spoken with their control and direction marks | low | `mount.ts` | "a name with a path, control and override characters is nowhere drawn or spoken with them" |
| R10 | list 18: a page's `Promise.prototype.then` that throws left an uncaught error of ours | low | `transport.ts` | "Promise.prototype.then throws: at most the one line, no error, and the page goes on" |
| R11 | list 19: tabs asleep for a day each spent one of the ten new sessions an hour (5 tabs: 5; 100 tabs: 10, the hour used up) | medium | `client.ts`: a hidden tab with no name and a day-old token waits until it is seen | "asleep for a day: closed chats spend no new session, and the one that is opened starts at once" |

3. **S20's case** stands in `chat-script.test.ts`, red before, green now. **The case of S20's review** stands in `FINDINGS.md` by its title: red before and after, because only the server can refuse it (reason there; text under "Red cases").
4. **L1 and L4** stand in `FINDINGS.md` with file, line, grade and result.
5. **No high defect** open; the row is in `autobuild/FABLE_OWED.md`.
6. **Size**: `pnpm build:widget`: `KW2: 8111 bytes gzipped of 15360`, `KW3: 15106 bytes gzipped of 15360` (before: 7975 and 14802). 254 bytes are left; the limit is unchanged.

Browser seconds: 30.5

(`pnpm test:e2e e2e/channels.spec.ts e2e/website-chat.spec.ts e2e/a11y/channels.spec.ts --reporter=list,json`: 6 passed, sum of the result times.)

7. **Checks**: `pnpm typecheck` 0; `pnpm lint` 0; `node tools/verify.mjs --only check`: "check ok", 42 checks; `node tools/checks/deploy-config.mjs` ok; the plan's test line: 83 files, 2,706 tests passed; `inbox.test.ts` and `chat-script.test.ts`: 63 passed.

`Verify:` line: OPEN. No full verify has ended; see "What is left".

Rows built: none

### Attacks

"L n" is the number in `S23_LIST.md`. "New" cases are in `packages/inbox-widget-chat/test/attacks.test.ts` (chat), `packages/inbox-widget-client/test/hardening.test.ts` (client) unless a file is named; "was there" is an older case, run again.

| | Attack | Result | Case |
|---|---|---|---|
| | **Hostile page** | | |
| 1 | 16 built-ins, among them `Array.prototype`, `JSON`, `fetch`, `Promise`, `attachShadow`, `adoptedStyleSheets`, `customElements`, `EventTarget`, each throwing and each lying, before the script loads (L18) | one defect (R10); else at most one warning, the page goes on | new, chat: "%s throws / lies: at most the one line…" |
| 2 | a `fetch` that never answers (L18) | held: gives up after its own time | new, chat |
| 3 | the page's own style on `*` | held; only the element itself can be hidden | new, chat: "a page whose own style hides or paints everything…" |
| 4 | element removed, or `body` swapped five times (L1) | R5 | new, chat; by hand in Chromium too: 1 chat, 0 errors |
| 5 | page cache copy with the empty element | R6 | new, chat |
| 6 | loaded twice; another workspace's chat on the same page | held: the first chat stays, one warning. Two workspaces on one page are therefore not possible | was there, "a second copy…" |
| 7 | in a frame whose outer windows throw | held | new, chat: "in a frame of another site…" |
| 8 | without `body`; by `document.write` | held | was there; new, chat |
| | **Hostile answer** | | |
| 9 | 10,000 messages, markup in each (L20) | drawn as text (about 1.7 s in the test's browser, once); a poll without news touches no node; the log was R8 | new, chat; was there, "attack-answers: 10,000 items…" |
| 10 | greeting of 1 MB with markup | one text; the real server caps it at 500 | new, chat |
| 11 | a cursor for ever; `retry-after` of years | held | was there, "attack-answers: a cursor that moves for ever…", "…a hostile retry-after…" |
| 12 | `fileId` or signed address of another origin or scheme | held: no byte goes out | was there, "attack-file: an address of another scheme…", "…a redirect of the PUT…" |
| | **Load** | | |
| 13 | 24 and 100 tabs, asleep a day (L19) | R11 | new, client |
| 14 | a closed tab beside a busy one for 26 hours | held: still told of a reply | new, client |
| 15 | clock 25 hours forward | held: same session | new, client |
| 16 | flapping network, one hour, up to two tabs (L11) | refuted: at most 12 session calls a minute of 20, no 429, one session | new, client: "every %i s, with %i tabs…" |
| 17 | 40 messages typed without a network (L13) | 30 sent, 10 refused and shown, 40 calls: accepted, DECISIONS | run by hand |
| 18 | 50 people of one office in one minute (L6) | **open**: 10 live, 40 read "no connection"; after 10 minutes 10 live, 20 with a wait of about 50 minutes, 20 "no connection" | by hand with the server's counters; FINDINGS (with row 21) |
| 19 | 50 open pages after an outage of 30 s, ten to an address (L6) | held: all live after one minute | by hand |
| 20 | 11 new sessions from one IPv6 /64 (L3) | **open**: all given | FINDINGS |
| 21 | 20 garbage calls to A, then an honest start at B (L5) | **open**: 429 without CORS | FINDINGS |
| 22 | 1,000 lists a minute, good and forged token (L4 of the list) | **open**: no 429 | FINDINGS |
| 23 | one stranger and the day's AI (L14) | **open**: the chats' half is one count per workspace | FINDINGS; was there, "website chats use at most half of them…" |
| 24 | a program without a browser, forged `Origin` (hosting list L4) | **open**: 10 sessions an hour and 30 messages a minute in each; a new secret ends them, a pause ends the chat | FINDINGS; new, green: `packages/server/test/inbox/widget/no-browser.test.ts` |
| 25 | a chat that names another workspace's host or domain as its site (hosting list L1) | **open**: taken | FINDINGS |
| | **Files** | | |
| 26 | name with a path, control and override characters (L16) | R9 | new, chat |
| 27 | other bytes of the same length on a retry (L15) | no harm: the old hash is refused, nothing is sent, later the new bytes go with their own hash | new, client: "to other bytes of the same length…" |
| 28 | `PUT` 200 without storing | held: "not sent" | new, chat |
| 29 | a cancelled `PUT` that arrives | held: in no message | new, chat |
| 30 | three uploads given up (L7) | **open**: no fourth file in that session | FINDINGS |
| 31 | file failed behind the name form | R3 | new, chat |
| | **Two tabs, two sites** | | |
| 32 | same key on two allowed sites | held: two conversations | was there, "storage-scope: two sites…", attack 9 through the script |
| 33 | storage cleared under way, second tab begins anew (L8) | R7 | new, client and `store.test.ts` |
| 34 | key renewed under way | held | was there, "attack-revoked-early…" (4) |
| 35 | A's token in B's entry | no words; the mark is **open** (S20's review) | was there, attack 8; FINDINGS |
| 36 | shared computer, first look fails, form filled in by the next person (L9) | **open**, product: the first visitor's conversation goes on | by hand; FINDINGS |
| 37 | details typed there (L10) | **open**, the same line: dropped without a word | by hand; FINDINGS |
| | **Snippet and attributes** | | |
| 38 | 14 titles and a mixed-case colour through `snippetOf`, HTML and the built script (L17) | held | new, `tools/build/test/snippet-to-chat.test.ts` |
| 39 | `data-*` that lie about the address | held: the script's own origin counts | was there, "is the origin of the script, whatever the attributes say" |
| | **Secrets** | | |
| 40 | mailbox passwords, Meta token, new Meta token, test channel's secret, after three kinds of refusal and closing (L21) | held: in no input, text, cache, storage, address or console line | new, `secrets-sweep.test.tsx` (12) |
| 41 | the same while the next person signs in (L21) | held | new, `secrets-sweep.test.tsx` (4) |
| 42 | the Meta flow under the next person's session (L2) | R4 | new, `late-answers.test.tsx` (6 and a control) |
| 43 | the visitor's token and the signed address | held | was there, "attack-token-visible…", "attack-file: the address is in no error…" |
| | **Keyboard and memory** | | |
| 44 | keyboard only while the network, then the server, fails | held: the focus is never lost, the words stay | new, chat: "the focus is never lost, Escape closes…" |
| 45 | an hour of asking (L12) | listeners, timers and nodes constant; the log was R8 | new, chat |

**What a hostile page can always read**: the panel is an open shadow root in the page's own document, so the page's scripts can read and change everything in it: the name, the e-mail address and every word typed or answered, and the token in its storage. Our promise is only that the chat fails quietly and the page keeps working.

### Server defects:

Not repaired (`packages/server/src/**` is not this step's). Each stands in `autobuild/FINDINGS.md`:

| | File | Grade |
|---|---|---|
| L1: another workspace's address as an allowed site | `inbox/widget/connection.ts:76-97` | low |
| L4: "answers only on these sites" binds browsers only | `inbox/widget/service.ts:315-318, 410-411` | low to medium |
| sessions counted per whole IPv6 address | `inbox/widget/service.ts:433-436` | medium |
| no limit on messages and lists per address | `middleware/route-limiter.ts:182-191` | medium |
| session calls counted over all workspaces, 429 without CORS (the office too) | `middleware/route-limiter.ts:186` | medium |
| given-up uploads keep their places | `inbox/widget/service.ts:541-548, 581-588, 698-706` | medium |
| the chats' AI share is one count per workspace | `inbox/ai/model.ts:116-124` | low to medium |
| S20's review: a list call names no chat | `inbox/widget/service.ts:300` | low |

**L2 and L3 (hosting)**: this step changes nothing about them; `vite.config.ts`, `vercel.json`, `widget.mjs` and `chat-plugin.mjs` are untouched.

### Red cases that do not stay in the tree

All eight of the first block were red as expected (`Tests 8 failed (8)`); helpers of `http-support.ts`, `a` and `b` two tenants with `inbox.widget`.

```ts
it.each([['the host of another workspace', () => hostA], ['a custom domain of another workspace', () => custom]])('L1: a chat may not name %s as a site it stands on', (_w, site) => {
  expect(widgetSettingsSchema().safeParse({ allowedOrigins: [`https://${site()}`] }).success).toBe(false);
});
it('L4: a program without a browser that names an allowed site gets no session', async () => {
  const ch = await widgetChannel(b);
  expect((await start(hostB, ch.key)).status).toBe(401);
});
it('3: eleven new sessions from eleven addresses of one /64: the eleventh is limited', async () => {
  const ch = await widgetChannel(b);
  const st = []; for (let i = 1; i <= 11; i++) st.push((await start(hostB, ch.key, { ip: `2001:db8:77:9::${i.toString(16)}` })).status);
  expect(st.at(-1)).toBe(429);
});
it.each(['good', 'forged'])('4: a thousand lists in a minute from one address with a %s token are limited', async (kind) => {
  const ch = await widgetChannel(b); const ip = address(); const { token } = (await start(hostB, ch.key, { ip })).body;
  const used = kind === 'good' ? token : `${token.split('.')[0]}.${'A'.repeat(43)}`;
  const st = []; for (let i = 0; i < 1000; i++) st.push((await getMessages(app, hostB, used, null, { ip })).status);
  expect(st).toContain(429);
}, 60000);
it('5: twenty garbage calls to one workspace do not shut the same address out of another', async () => {
  const ch = await widgetChannel(b); const ip = address();
  for (let i = 0; i < 20; i++) await postSession(app, hostA, 'garbage', { ip });
  const r = await postSession(app, hostB, { key: ch.key }, { ip });
  expect.soft(r.headers.get('access-control-allow-origin')).toBe(SITE);
  expect(r.status).toBe(200);
});
it('7: three uploads given up more than a day ago take no place any more', async () => {
  const ch = await widgetChannel(b); const s = await start(hostB, ch.key); const bytes = new TextEncoder().encode('hello');
  const up = () => postMessages(app, hostB, s.body.token, { uploadStart: { name: 'a.txt', size: bytes.byteLength, type: 'text/plain', sha256: sha256Hex(bytes) } });
  for (let i = 0; i < 3; i++) expect((await up()).status).toBe(200);
  await inChange(b.db, (tx) => tx.query(`update tenant.file_objects set created_at = now() - interval '25 hours' where tenant_id = $1::uuid and status = 'uploading'`, [tx.tenantId]));
  await sweepFiles(jobContext(b, newId()) as never);
  expect((await up()).status).toBe(200);
});
```

The case of S20's review, for `chat-script.test.ts`, red before and after:

```ts
it("TINB2 attack 8 through the script: with A's token in B's entry, the closed chat of B marks nothing of A's conversation as new", async () => {
  const who = visitor(SHARED);
  const first = await conversation(a, who, ['I am a visitor of A', 'A answers its visitor']);
  await first.page.close();
  for (const host of [a.t.ids.host, b.t.ids.host]) {
    const name = entryName(host, b.channel.key);
    const poisoned = visitor(SHARED, [[name, entry(first.token)]]);
    const page = await openPage(poisoned, { host, key: b.channel.key });
    expect(page.shows('.mark')).toBe(false);
    await page.close();
  }
});
```

### Own faults, planted one at a time and taken out

21 faults. 17 were caught at once. Four were missed, and each got a case: listeners left on the page, the log of an ended conversation kept, the places of an old conversation kept for a new one, and a sleeping tab that ignored a token another tab had fetched. Planted again, all four were caught. The others: element removal not noticed; client not stopped; countdown and page lock left; only `html` watched; only `body` watched; an empty element taken for a chat; the empty element left; the first list always history; no bound on the log; marks spoken; failed file not told; a place written into any entry; a place nobody saw written; a sleeping tab asking for a session; a tab in use taken for asleep; the answer not waited for; the Meta flow with the plain `api`.

### Existing tests changed

- `store.test.ts`, "store-seen: goes to the token another tab stored…": it had this page's place written into any token another tab stored, also that of another conversation, which is defect R7. The other tab now renews the same session, which is what the title says; three cases added.
- `announce.test.ts`, "a page of the history is as long as the client's": it compared a constant that is gone; three cases of the same rule as a visitor meets it stand in its place.
- `mount.test.ts`, `world.ts`: the test client has `stop`, the listener its third argument, the test window a `MutationObserver`.

Deviations:

- The brief places the snippet's round trip with the setup tests. The import rule forbids app and chat to import each other, so it stands in `tools/build/test/`.
- After R4 the clean-up stops as well: a connection the first person's press had already made may stay without a channel, and an administrator removes it under Connections. A tab knows of another person only once it has read who is signed in.
- L9 and L10 lie in files this step owns and are left open: ending a conversation is a new function with new words, the owner's to decide.
- Rows 17, 18, 19, 36 and 37 were measured by hand and have no case in the tree, as they record behaviour nobody has agreed to keep.
- Forms: only `MetaForm.tsx` changed, and only who its calls are sent as; what it sends is as before (`meta-form.test.tsx`, `forms-as-stored.test.tsx` green).
- `autobuild/state.json` was changed by the orchestrator before this step began.

Skipped: none. No live check belongs to this step.

Searched and used (rule 14): `ownWork`, `UNSAFE_CHARS`, the fake server, the test worlds and the browser's `AbortController` and `MutationObserver`. No package was needed or added.
