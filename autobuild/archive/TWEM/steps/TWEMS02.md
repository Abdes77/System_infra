# TWEMS02 · Fake server and the contract as runnable cases

## Outcome

`@erp/inbox-widget-client/testing` holds three things: a fake of the three routes, a stand-in for how a browser hides answers without
CORS headers, and the contract of `TWEM-wire.md` written as cases that run against **any** server. Here they run against
the fake; TWEMS05 runs the same cases, unchanged, against TINB2's real routes. That is what later catches a change of the contract, so a case that
is vague here is a hole there.

**Group A.** Needs nothing of TINB2 in the tree: the fake and the cases are written from `TWEM-wire.md`, and the cases reach a
server only through the object they are given.

## Read

- autobuild/steps/TWEM-common.md, TWEM-wire.md and TWEM-verify.md (its part for builders)
- packages/inbox-widget-client/src/{ports,wire,input}.ts
- packages/ads-wire-meta/package.json; packages/ai-evals/package.json (an entry `./testing`)

## Owns

- packages/inbox-widget-client/src/testing/**, packages/inbox-widget-client/test/{browser-fetch,contract}.test.ts,
  packages/inbox-widget-client/package.json (the export `./testing`), docs/DECISIONS.md (lines), autobuild/FINDINGS.md (only as TWEM-verify.md says)
- packages/inbox-widget-client/test: the import and DOM tests of TWEMS01, only if their exemption of `src/testing` has to change

## Do not change

- packages/server, packages/db, packages/api-contract, apps, templates, e2e, autobuild/steps/twem-checks.mjs; the package's other `src` files (a fault there: repair it with a test and name it in the report)

## Interfaces

```ts
type Handle = (request: Request) => Promise<Response>;            // the fake's, and the real app's `fetch`
browserFetch(handle: Handle, page: { origin: string; address?: string }): FetchPort
interface FakeWidgetServer { handle: Handle; key: string; sites: [string, string]; /* and what ContractTarget needs */ calls: Request[] }
createFakeWidgetServer(options?: { now?: () => number }): FakeWidgetServer
interface ContractTarget {
  handle: Handle; base: string; key: string; site: string; otherSite: string; strangerSite: string;
  advance(ms: number): void;                                        // the clock of tokens and sessions; on the real server NOT of the two 429 counters
  store(messageId: string): Promise<void>;                          // the visitor's message becomes visible
  reply(messageId: string, text: string, author: 'member' | 'ai', state: 'sent' | 'queued'): Promise<{ id: string; settle(): Promise<void> }>;
  fillMessages(token: string, count: number): Promise<void>;        // counts sent messages without sending them
  closeConversation(messageId: string): Promise<void>;              // the conversation that holds this message
}
const CONTRACT_CASES: readonly { id: string; title: string; run(t: ContractTarget): Promise<void> }[]
const INPUT_SAMPLES: { text: Sample[]; name: Sample[]; email: Sample[]; phone: Sample[] } // Sample: { value, ok }
```

- `browserFetch` does what a browser does: sets `Origin` (leaves it out on a same-origin `GET`); on a cross-origin request answers with a `TypeError` when
  `access-control-allow-origin` is not the page's origin; hides response headers that are neither CORS-safelisted nor exposed; honours the signal;
  refuses `credentials` other than `omit`, a redirect, and a request header the preflight does not allow (it asks the handle with `OPTIONS`,
  once per path **and page**). `address` goes into `x-forwarded-for` of every call, the `OPTIONS` included, as a proxy would: the limiter in memory counts both.
- The fake holds state in memory: 24-hour tokens, both `429`s, the cursor that waits, conversations that close, and the one refusal; its limiter in memory counts `OPTIONS` too. It takes no shortcut the real server does not take.
  It has switches for tests: go offline, lose an answer after storing the message, answer 5xx, revoke a session.
- Cases throw a plain `Error` that says what was expected and seen. No `vitest` import anywhere in `src`, no assertion on wording
  except the refusal's `code`. Each case makes its own session with an address of its own.
- The real server's counters run on real time, so no case waits for or advances past a limit: a case that sends many texts (`W06`) uses a new session
  for every 25, and one that starts many sessions (`W07`) a new address each. `W18` allows up to 40 calls because the limiter's minute may turn over in between.

## The cases

`W01` start: `200`, exactly the four members, `expiresAt` 24 h after the server's now, headers of a readable answer · `W02` resume: same conversation, new
end, `resumed: true`; start-form values are not refused · `W03` past 24 h: messages `401`, session `resumed: false`, empty list; polling does not move the end · `W04` forged
and other-site token: messages `401`, session starts anew · `W05` every refusal of section 3 is one status, one body and no CORS header, `null` origin and missing bearer included ·
`W06` text bounds by `INPUT_SAMPLES.text` · `W07` start-form bounds by the other samples · `W08` a stored message is listed with exactly the four members, its id the
`messageId` of the post · `W09` empty list and cursor; empty, unreadable, doubled and foreign parameters · `W10` nothing new keeps the cursor · `W11` replies of `member` and `ai` ·
`W12` a queued reply holds the cursor: the later message comes again, and the reply appears once settled · `W13` one visitor message and 100 sent replies: 100 items, then 1 by the cursor ·
`W14` the 11th new session of an address in an hour is `429`, readable, `retry-after` 1 to 3,600; a resume is not counted · `W15` the 31st message of a minute likewise ·
`W16` preflight on both paths · `W17` over 2 MiB: `413` without CORS · `W18` the limiter in memory: from one
address, pairs of `OPTIONS` and a **resume** with one valid token (a new session would meet `W14` first) until the first `429`: it comes after at least 20 and at most 40 calls, both kinds counted, has no CORS header, and a following `OPTIONS` is refused too ·
`W19` a closed conversation is never reopened: the next message starts a new one; the list without a cursor shows only the new one, with the old cursor only what is new, and the session still resumes.

`INPUT_SAMPLES` has both sides of every bound (0, 1, max, max + 1, only spaces, U+0000, a lone surrogate, a tab in a name, dots and quotes in e-mails, letters in a phone).

## Done when

- `pnpm test packages/inbox-widget-client` passes; `contract.test.ts` runs all 19 cases against the fake, titles `fake W01` to `fake W19`
- the same file holds, for each sample, that `src/input.ts` agrees with `ok` (tag `samples:`)
- `contract.test.ts` proves that the cases bite (tag `bite:`): each of these fakes, changed by wrapping its handle, fails at least one case: a member renamed, a member added,
  12-hour tokens, a text limit of 1,000, another name for `after`, CORS headers on the `401`, `403` instead of `401`, no `retry-after`, 50 items per list, a limiter of 5 or of 100 calls, a list that joins closed and open conversations
- `browser-fetch.test.ts` proves each sentence about `browserFetch` (tag `browser:`)
- `node autobuild/steps/twem-checks.mjs code TWEMS02` and `node tools/checks/egress-only.mjs` exit 0
- the report has the lines `Rule 14:`, `Copied files:` and the `Verify:` line or lines of TWEM-verify.md

## Out of scope

- The client (TWEMS03); anything that starts a server or opens a connection
