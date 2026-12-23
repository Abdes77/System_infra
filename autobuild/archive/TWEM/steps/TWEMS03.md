# TWEMS03 · The client: session, sending, polling, recovery

## Outcome

`createWidgetClient` keeps one visitor's conversation: it starts or resumes the session, sends in order, polls, recovers from a dead
session, and gives its listener one ordered list and one status. KW1: every case below passes against the fake server through `browserFetch`.

**Group A.** Needs nothing of TINB2 in the tree: it uses only this package, and its proof is the fake of TWEMS02. TWEMS05 repeats the main path
on the real routes.

## Read

- autobuild/steps/TWEM-common.md, TWEM-wire.md and TWEM-verify.md (its part for builders)
- packages/inbox-widget-client/src/** (all)
- port source `src/browser/main.ts`, only lines 385 to 640: `remember`, `startSession`, `schedule`, `poll`, `post`, `sendText` (single flight, refetch, local
  messages replaced by the server's). Not ported: DOM, profile form, photos, realtime, typing, badge

## Owns

- packages/inbox-widget-client/src/{client,messages,index}.ts, packages/inbox-widget-client/test/client*.test.ts, THIRD_PARTY.md (rows), docs/DECISIONS.md (lines), autobuild/FINDINGS.md (only as TWEM-verify.md says)

## Do not change

- packages/inbox-widget-client/src/testing/contract-cases.ts (the contract), autobuild/steps/twem-checks.mjs, packages/server, packages/db, packages/api-contract, apps, templates, e2e.
  A fault in the fake, `browser-fetch.ts` or a TWEMS01 file: repair it with a test and name it in the report under `Shared ground changed:` (else `none`)

## Interfaces

```ts
createWidgetClient(o: { baseUrl: string; key: string; storage: StoragePort; fetch: FetchPort; clock: ClockPort; random?: () => number }): WidgetClient
interface WidgetClient {
  start(profile?: WidgetProfile): Promise<{ greeting: string; resumed: boolean; profileTaken: boolean }>;
  send(text: string): Promise<{ messageId: string }>;
  retry(id: string): Promise<{ messageId: string }>; // a `failed` message, as a new send in its place
  discard(id: string): void;                          // takes a `failed` message out of the list
  onMessages(listener: (messages: readonly WidgetMessage[], status: WidgetStatus) => void): () => void; // called at once, then on change
  setVisible(visible: boolean): void; // starts visible; `true` again means "ask now" (the page's `online` event)
  stop(): void;
}
type WidgetStatus = 'idle' | 'starting' | 'live' | 'reconnecting' | 'refused' | 'stopped';
interface WidgetMessage { id: string; author: 'customer' | 'member' | 'ai'; body: string; at: string; state: 'sent' | 'sending' | 'failed' }
```

`random` (0 to 1, default 0.5: the client has no chance of its own) spreads each backoff by ±20 %. A rejected send carries `localId`, the message's id in the list.

## Rules

1. **Start.** Checks the profile (no call on a fault), offers the stored token (D3), keeps the profile in memory for a later new session. Calls at the same moment share one request; while live it answers from memory. The server stores the details only with
   a **new** session: `profileTaken` is true only then, so the page knows when they were not taken. A failure rejects (`limited`, `refused`, `unreachable`, `server`), status `idle`, or `refused` on a readable `401`. After success it polls at once.
2. **Same conversation or not.** `resumed: true` for the token in memory: all stays. `resumed: true` for another token (another tab renewed it: normally the same session): the list stays until the next good list, asked **without** cursor; if both share an id they are merged, else the
   server's messages are replaced. `resumed: false`: the server's messages and the cursor are dropped. Own messages still `sending` or `failed` always stay: they are the visitor's words.
3. **Poll.** One at a time. 3 s after the last answer while visible, 30 s hidden. `setVisible(true)` polls at once, not inside a `retry-after`. If the cursor changed and the page is empty or holds a new id, ask again at once; otherwise wait as usual (D6).
   `429`: wait `retry-after`, at least the usual pause.
4. **One count of failures** for lists that end `unreachable` or `server` (in a browser a `5xx` is `unreachable` too). Pauses 3, 6, 12, 24, 48, then 60 s, hidden never under 30 s. **Only a good list resets it**, never a good session call.
5. **Recover** (status `reconnecting`): on a readable `401` of the list at once; after two `unreachable` lists in a row (D1), and then only when the session check's own wait is over: 6, 12, 24 s ... up to 300 s since the last check, reset by a good list too. It reads the storage again and
   offers a token another tab has written, else its own, with the kept profile. Good: back to polling with the pause of rule 4. Readable `401`: status `refused`, everything stops until `start()`. `unreachable` or `server`: only this session call is repeated, on its own
   wait, no list call in between. `429`: wait `retry-after`. A readable `401` of the first list after a good check: `refused`, stop. Without a good messages call in between there is never more than one new session.
6. **Renew.** 12 h after the last good session call, by the injected clock, the next poll or send does a session call **first** (D4), so a send after a night's sleep never meets a dead token.
7. **Send.** Not started or stopped: `not_started`. Checked first (D5). One request at a time, in order of the calls. The list shows it at once as `sending` with id `local:<n>`; success replaces the id. While `reconnecting` it waits, and it **triggers the session check at once** when 3 s have passed since
   the last (not inside a `retry-after`). Readable `401`: recover, send once more; again `401`: `failed`, `refused`, polling goes on. `429`: `failed`, `limited` with `retryAfterMs`. `unreachable` or `server`: `failed`, whatever a later session check says (D7); a poll follows. A failed one is never repeated except by `retry`.
8. **List.** Unique by `id`, sorted by `at` as an instant, then by arrival. Own messages not yet listed stand after them in sending order; when listed, the server's version takes the place. A listed `customer` message removes the oldest `failed` one with the same body only if its answer was
   **lost**, the listed one was first seen after that send began, and no answered send of this client owns its id. The listener gets new arrays, only on a change; a listener that throws harms nobody else.
9. **Clock.** Pauses are timers of their own length, never a comparison of two readings, so a changed clock cannot stretch them. Where readings are compared (12 h, 3 s), a clock that went backwards counts as due.
10. **Stop.** Aborts what runs, clears every timer, waiting sends reject with `stopped`, status `stopped`, then no more listener calls. The token stays stored; `start()` works again. Nothing of an old run changes a new one.

## Done when

- `node autobuild/steps/twem-checks.mjs code TWEMS03` exits 0. Test titles begin with these tags, each proving its rule through `browserFetch` and the fake:
  `start:`, `start-shared:`, `start-input:`, `start-profile:` (taken, and not taken on a resume), `token-reuse:`, `storage-scope:` (two sites, two APIs, two keys), `storage-broken:`, `send:`, `send-order:`, `send-input:`, `send-limited:`, `send-lost-answer:` (stored, answer lost: one message on the server, the failed one goes when it is listed;
  a failed "yes" that never arrived stays when a later "yes" is listed), `send-lost-asleep:` (stored, answer lost, 25 h asleep: still one message on the server), `retry:`, `discard:`, `receive:`, `poll-visibility:`, `poll-one-at-a-time:`, `poll-repeats:`, `poll-late:`, `poll-stuck:` (120 behind a stuck one: no duplicate, one call per
  pause), `poll-catch-up:` (also over an empty page whose cursor moved), `poll-429:`, `poll-backoff:`, `list-down-session-up:` (one hour: count lists and session calls; both pauses grow, at most 100 lists and 20 session calls), `offline-and-back:` (also: a send ends the wait), `expired-in-browser:`, `expired-readable:`, `refused-stops:`,
  `one-new-session:` (counts session calls), `renew:` (48 h of polling, one conversation), `other-tab:` (its token; and the same session with a newer token, one failed message and a short network loss: nothing disappears), `clock-jump:` (a day back, a day forward), `stop:`, `stop-start:`
- no test waits for real time; the package's own run stays under 10 s
- `node tools/checks/egress-only.mjs` exits 0
- the report has the lines `Copied files:`, `Shared ground changed:` and the `Verify:` line or lines of TWEM-verify.md

## Out of scope

- The page's events, texts, sound, unread count (the screen); files (D11); the bundle (TWEMS04)
