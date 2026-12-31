Reviewer: an independent Claude session that did not see the work (docs/REQUIREMENTS.md section 12).

# Review of the merge 8cb2ed4a7 (main 3ba862cac into the inbox and meetings track) and of the touch rule

**Verdict: not approved.** The merge itself lost no line of main or of the track, and the memory for typed text is right. But the
inbox and meetings writes do not follow main's rule of repairs 4: they put late rows into the next user's cache and repeat or make
calls in the next user's session. Findings 1 to 3 need a repair; the others can follow.

## Findings

### 1. High: a late row of the user before lands in the next user's record cache
`packages/runtime/src/data/inbox/changes.ts:33` and `:39` call `replaceRow(client, …)` on the raw client, not on `ownCache(client)`.
The `records` keys name no user, so the user id in the inbox keys does not help here.

Scenario: Ada assigns a lead (or sets a conversation's state) on a slow line. Ben, of the same workspace, signs in in another tab and
`me` names him. Ada's answer comes. Her row, with the fields and the record her rights show, is now in Ben's cache under `recordKey`,
and in each of his cached lists that holds that id. The invalidation that follows re-reads only what is on screen; an unobserved
entry stays until it is opened or collected, and is drawn first then. The row of a `CONFLICT` (`current`) takes the same way.
Main's own writes use `ownCache` for exactly this.

Reproduced for `assignLead` and `setStatus`: `getQueryData(recordKey(…))` was undefined after the sign-in and held the row after the
late answer. The conflict branch and `assign` (which shares `change`) were only read.

### 2. High: three inbox writes are repeated in the next user's session
`packages/runtime/src/data/inbox/changes.ts:123` (`assignLead`), `inbox/sending.ts:270` (`retry`, whose callback always answers true,
`:275`) and `inbox/sending.ts:299` (`markRead`) use `repeated` without a check of whose client it is; its default is "go on"
(`live/attempts.ts:81`). Main's rule (`writeRetryOf`, `maySend: cache.mine`) is "never once somebody else has signed in: it would be
sent in their name".

Scenario: Ada assigns a lead and the call ends without an answer. Ben signs in within the 0.5 s or 1 s pause. The repeat goes out
with Ben's session: the assignment, the customer message sent again, or the read mark is Ben's act, also in the audit log.

Reproduced for all three: a second call was made after `me` named the next user. `send` is right (one call), because it asks whether
its attempt is still kept.

### 3. Medium: a booking pressed by the user before can be made anew in the next user's name
`packages/runtime/src/data/meetings/access.ts:276`: `if (earlier && isCancelled(row)) return book(meeting)` does not ask whether the
client is still this user's. In `book` the guarded memory writes nothing, but the call is sent.

Scenario: Ada's booking got no answer, was in fact stored, and was cancelled since. She presses again; while that call is under way
Ben signs in. The answer says "cancelled", and a new booking with a new `commandId` goes out in Ben's session, for Ada's customer.
Reproduced: two `schedule.book` calls, the second after the sign-in. It needs a rare order of events, hence medium.

### 4. Low: the next user's press on an AI draft can be answered by the press of the user before
`packages/runtime/src/data/inbox/drafts.ts:91`: the name given to `once` is `draft <messageId>`, without tenant and user (`retry`
and `cancel` have both).

Scenario: Ada presses "discard" and the answer is slow. Ben signs in and approves the same draft with his own words. He gets Ada's
promise; `approveDraft` is never called. Reproduced: 0 calls of `approveDraft`.

### 5. Low: nothing tests that `stack.mjs` uses the key rules it imports
`tools/dev/stack.mjs:88`, `:108`, `:179`, `:203`. The behaviour is right today (table below), but the tests call `secretsEnv` and read
`NO_CLIENT_KEYS` by themselves; of `stack.mjs` they read only the names. Four planted faults stayed green (D3 to D6).

Scenario: a later merge drops `...NO_CLIENT_KEYS` at the admin API or the staff worker. With `ADS_MANAGER_PRIVATE_KEY` in the shell,
the staff worker gets the private key and no test says so; the admin API refuses to start. The gap for `NO_CLIENT_KEYS` was on main
before; the one for `secretsEnv` came with the track.

### 6. Low: nothing tests that a tap reads what the touch rule leaves out
`packages/runtime/src/nav/prefetch.ts:185` (`loadPage`). The comment at `prefetchPage` promises "its tap reads what is left". With
`cannotHover()` also passed in `loadPage` all tests stay green (T4).

Scenario: somebody moves the rule into `startPage`. On a phone the inbox then opens without its read ahead and shows a second loading
state, which is what `ahead` was made to avoid.

### 7. Note: a listener of `onClientLeft` that throws stops the change of user half way
`packages/runtime/src/data/cache.ts:492` has no `try`, unlike `clearRuntimeCache`. After a throw the waiting writes stay and
`onOwner` / `onOtherUser` are not told, so the screen of the user before would stay. The one listener there today does not throw.
Read only.

## What was asked, and the answer

- **Lines of main lost or weakened:** none in the eight files. The two changes in `tools/dev` move the client API's key from its
  `extra` into `secretsEnv`; the result is the same. **Lines of the track lost:** none.
- **Order of listeners:** right. `empty` drops the queries, then tells `onClientLeft`, before `onOwner` and `onOtherUser`; React hears
  of both in one tick, and `key={tenure}` mounts everything anew.
- **Import order of `memory.ts`:** it does not matter. The module registers when it loads, and no store can exist before that.
- **Snapshots:** `useMemory` gives the stored value itself, so it is stable; after the emptying it gives undefined.
- **Late writes to the memory:** `set` compares the tenure and drops them. Coming back as the first user is another tenure, so
  nothing of the first time returns.
- **Late writes to the inbox and meetings entries of the query cache:** `changePages`, `takeNewest` and the setters for reply options and
  conversations change only what exists, under keys with the user id; reads under way are aborted with their query. The hole is the
  `records` keys (finding 1).
- **The two changed tests:** right, not weakened. "Nothing of the user before is held" includes typed text, so "gone" is the stricter
  expectation; both turn red when the emptying is taken out (M2, C1). In the meetings test the refused poll had to go because the
  client is now emptied before that poll is due: the lever would have hit the next member's own read.
- **Touch rule:** followed through every caller. `RuntimeShell` (pointer and focus) passes nothing and gets the rule; `warmApp` passes
  `wide`; `loadPage` (only `apps/client/src/page-data.ts`) always reads all. `nodesOf` no longer reads for blocks inside a hidden one
  or one whose feature is off, which are not drawn. No defect found.

### Who gets which key in the local stack
Taken by running each version of `stack.mjs` with `spawn`, `spawnSync` and `fetch` replaced by stubs (nothing was started) and both
keys set in the shell.

| Process or step | Secrets key: track | main | merge | Ads key: track | main | merge |
|---|---|---|---|---|---|---|
| client API | yes | yes | yes | yes | yes | yes |
| worker | yes | no | yes | yes | yes | yes |
| seed | yes | no | yes | yes | yes | yes |
| admin API | no | no | **no** | yes | no | **no** |
| staff worker | no | no | **no** | yes | no | **no** |
| portal API, migrations, stand-ins, both Vite apps | no | no | no | yes | yes | yes |

The worker's new key matches `docs/RUNBOOK.md:613`. The ads key still reaches the last row from the shell, as on main.

## Planted faults

Each was restored with `git checkout`.

| Fault | Red |
|---|---|
| C1 `cache.ts`: `empty` tells no `onClientLeft` listener | live/memory (2), inbox/kept, meetings/kept |
| C2 `cache.ts`: `clearRuntimeCache` calls no listener | data/cache-cleared and others, 9 in all |
| C3 `cache.ts`: `leaveTo` does not empty | data/owner, live/memory, shell-other-user (2) |
| C4 `cache.ts`: `ownCache.setQueryData` without `mine()` | data/owner (4) |
| I1 `index.ts`: export `leaveTo` lost | another-user, offline-start and others, 13 in all |
| I2 `index.ts`: export `onRuntimeCacheCleared` lost | data/cache-cleared (7) |
| I3 `index.ts`: export `useOwnerOf` lost | shell-other-user, offline-start, 7 in all |
| I4 `index.ts`: type export `InboxApi` lost | **none**; nobody imports it from there, so no harm |
| M1 `memory.ts`: late write allowed | live/memory (2) |
| M2 `memory.ts`: not emptied for another user | live/memory (2), inbox/kept, meetings/kept |
| M3 `memory.ts`: emptied, but the screen not told | live/memory (2) |
| M4 `memory.ts`: not emptied at sign-out | live/memory, inbox/kept, meetings/kept |
| P1 provider: `key={tenure}` lost | data/owner (2) |
| P2 provider: does not follow `onOtherUser` | data/owner (2), shell-other-user |
| A1 `api.ts`: the shell's client does not follow `onOtherUser` | shell-other-user (3) |
| D1 `lib.mjs`: the staff worker gets the secrets key | secrets-env (2) |
| D2 `lib.mjs`: the worker gets none | secrets-env (2) |
| D3 `stack.mjs`: `start` without `secretsEnv` | **none** (finding 5) |
| D4 `stack.mjs`: admin API without `NO_CLIENT_KEYS` | **none** (finding 5) |
| D5 `stack.mjs`: staff worker without `NO_CLIENT_KEYS` | **none** (finding 5) |
| D6 `stack.mjs`: `step` without `secretsEnv` | **none** (finding 5) |
| D7 `lib.mjs`: `NO_CLIENT_KEYS` without the ads key | ads-manager-key |
| T1 `prefetch.ts`: touch rule off | render/prefetch |
| T2 `prefetch.ts`: `wide` ignored | nav/ahead, nav/warm |
| T3 `warm.ts`: not `wide` | nav/warm |
| T4 `prefetch.ts`: `loadPage` follows the touch rule too | **none** (finding 6) |
| T5 `prefetch.ts`: a hidden block no longer hides those inside it | nav/ahead |
| T6 `prefetch.ts`: rule turned round | nav/ahead (2), render/prefetch |

The faults ran against the suites that belong to them, not the whole set: C, I, M, P and A against runtime `data`, `live`,
`offline-app`, both `kept` files and the client's `another-user`, `shell-other-user` and `offline-start`; D against `tools/dev` and
`tools/test/ads-manager-key`; T against runtime `nav` and `render/prefetch`, T4 also against the client's `page-data*`.
"None" means none of those.

## What I ran

- `pnpm test packages/runtime apps/client tools/dev`: first run 1 failed, 2761 passed. The failure was
  `apps/client/test/page-data-builder.test.tsx`, "keeps the previous page visible until the builder and its draft are ready". It passed
  twice alone, and the whole set passed afterwards with `tools/test/ads-manager-key` added (2766 of 2766). Neither the test nor its cause
  was looked into further; it looks like a test that depends on the machine's load.
- That set includes another-user, shell-other-user, offline-start, data/owner, device/boot-offline and offline-app.
- `pnpm typecheck`: exit 0, but all 48 results came from the cache.
- The 28 planted faults above.
- Eight probes of my own for findings 1 to 4 (one of them, `send`, passed), and one control for finding 3 without a sign-in. They were
  removed from the worktree.
- The three versions of `stack.mjs` with stubs.

## What I only read

- The diffs of the eight files against both parents; `cache.ts` as a whole, the provider's diff.
- `data/inbox/*`, `data/meetings/*`, `data/live/*`, `ahead.ts`, `nav/*`, `optimistic.ts` (`replaceRow`), the client's `page-data.ts` (part).
- The minimum counts in `tools/accept/suites.json` (199 and 30): higher than main's, not checked against a browser run.
- Not run: `pnpm verify`, the browser suites, anything that needs a server or a database.

# Second reading

Of the repair commit 3a1ed0a9c (against c815f068d) and of the second merge c815f068d (main 2e056ed73).

**Verdict: approved with findings.** Findings 1 to 7 hold no more. No write of the inbox or the meetings that goes out in the next
user's name was found any more, and no answer that lands in what the next user holds. What is open is low.

## The seven findings

| Finding | Now |
|---|---|
| 1 late row in the `records` cache | gone; `replaceRow` and the setters go through `ownCache`, the conflict too |
| 2 three repeated writes | gone; `repeated` has no default any more, so every caller must say whether to go on |
| 3 booking made anew | gone; it answers "unknown" |
| 4 `once` shared between users | gone; the name holds the tenure, for every caller |
| 5 `stack.mjs` not tested | gone; the check reads the text of the file, so a rewrite with the same effect turns it red too |
| 6 tap on a touch device not tested | gone |
| 7 a listener that throws | gone in the code; no test holds it (finding 9) |

All eight probes of the first reading, unchanged, pass now.

## Open findings

### 8. Low: a chain of reads of the user before goes on in the next user's session
- `packages/runtime/src/data/inbox/access.ts:317`: the pages of a lead's conversations are read one after the other without a look at
  the `signal` or the owner. The other paged reads look at it.
- `packages/runtime/src/data/inbox/layer.ts:106` (`search`, called from `sending.ts:118`, `:205` and `drafts.ts:49`) likewise.

Scenario: Ada's send had no answer, the repeat is refused, and Ben signs in before that refusal. The timeline of Ada's lead is
then read in Ben's session, page after page, to find her message. Reproduced for the conversations (one further page) and for the
search after a send (one read). The server decides by Ben's rights, it is no write, and the answer is put nowhere. It costs
requests, and a refusal is logged under Ben. The calls from `drafts.ts:49` and `sending.ts:205` were only read.

### 9. Low: five lines of the repair are held by no test
- `cache.ts`: the `try` around the `onClientLeft` listeners.
- `inbox.ts:43` and `meetings.ts:41`: handing `cache.mine` to `later`. `later` itself is tested, with a stand-in for `mine`.
- `inbox.ts:28` and `meetings.ts:28`: the check after the layer was loaded for a read ahead.

Scenario: somebody passes `() => true` in `inbox.ts`; a press made by the user before while the chunk was loading goes out as the
next user again, and all tests stay green. My probe saw the wiring work for the inbox today: the calls of an old `inbox` object are
refused after the change of user and send nothing.

### 10. Note: two marks are still set on the raw client
`inbox/changes.ts:44` and `meetings/access.ts:197` call `markFresh`, and the invalidation beside it, also after the change of user;
main's `rereadType` stops first. The effect is one more read of what the next user has on screen, and totals asked fresh for 5 s.
No data of the user before is in it. Read only.

## The same kind of hole elsewhere in `inbox`, `meetings`, `live` and `ahead.ts`

Apart from findings 8 and 10, none found.
- **Writes:** every call goes through `later`, which asks `mine` when the call is made and again after the chunk was loaded. The
  only writes made later than that are repeats and `book` in `meetings/access.ts`; all of them ask first.
- **Answers:** `changePages`, `takeNewest`, the free times and the reads in pages still use the raw client. Their keys name the user, and they
  change only what is there or stop with their aborted query. If the first user comes back, a late answer of their first stay can
  touch their own list; it is nobody else's.
- **The moment of sign-out:** between a sign-out and the next `me`, `mine` still says yes. That is main's own rule for its writes
  ("once the new `me` is known"), so it is no difference. `send` and `book` are stricter, since the emptied memory stops them.

## One user alone

Nothing broken. Probes: after a new `me` answer, after new rights, and after a sign-out and in again as the same user, a repeat goes on,
its row lands, typing and sending work. Somebody who comes back after another user can write again. After `leaveTo` from another
client of the page the next user can send. A preview was only read: its `me` names the same user, so its tenure does not change.

## The second merge

- Every line main added or took away between 3ba862cac and 2e056ed73 in `packages`, `apps`, `tools`, `.dependency-cruiser.cjs`,
  `package.json` and `pnpm-lock.yaml` is in the merge, and no line beyond them (compared as sorted lists of changed lines: 0 lost, 0 extra).
- `git diff 2e056ed73 c815f068d --stat -- packages apps tools` holds 225 files, by their names all of the inbox, the meetings, the scheduling page and
  what they use on the server and in the seed; no file is deleted.
- No file under `packages`, `apps` or `tools` was changed by both sides. Of the rest, `.dependency-cruiser.cjs` and `pnpm-lock.yaml`
  were: both hold main's lines and the track's (`dates` for the formula package; two dependencies). The documents and
  `autobuild` files both sides changed were not looked at.

## Planted faults

Each restored with `git checkout`. R1 to R4, R7 and L ran against runtime `inbox`, `meetings`, `live`, `nav`, `data` and
`render/prefetch`; R5 against `tools/dev` and `tools/test/ads-manager-key`; R6 against `nav` and `render/prefetch`.

| Fault | Red |
|---|---|
| R1a answer's row put on the raw client | inbox/another-user (2) |
| R1b conflict's row put on the raw client | inbox/another-user (2) |
| R1c the lead's own entry put on the raw client | inbox/another-user |
| R2a, R2b, R2c `assignLead`, `retry`, `markRead` repeated whoever is signed in | inbox/another-user, one each |
| R3 booking made anew whoever is signed in | meetings/book-once |
| R4 `once` without the tenure | inbox/another-user |
| R5a, R5d `start` and `step` without `secretsEnv` | secrets-env, one each |
| R5b, R5c admin API and staff worker without `NO_CLIENT_KEYS` | secrets-env, one each |
| R6 `loadPage` follows the touch rule | nav/ahead |
| R7 no `try` around the listeners | **none** (finding 9) |
| L1 `later` does not ask `mine` | live/later |
| L2, L3 `inbox.ts`, `meetings.ts` hand over "always mine" | **none** (finding 9) |
| L4, L5 no check after loading in the two reads ahead | **none** (finding 9) |

## What I ran

- `pnpm test packages/runtime apps/client tools/dev`: 2773 of 2773 passed, on the clean tree after the faults.
- `pnpm typecheck`: exit 0, all 51 results from the cache.
- The 19 faults above.
- The eight old probes, and ten new ones: eight passed, the two others are finding 8. A first run of the new file hung because my probes left
  their pages mounted, with stand-in servers that named different users; with each page unmounted it ended normally.
- All probes are removed from the worktree.

## What I only read

- The diff of the repair with its tests; `drafts.ts`, `pages.ts`, `checking.ts`, `newest-page.ts`, `leaving.ts` and `ahead.ts` for the question above.
- The file list of the second merge, and the diff of the two shared configuration files.
- Not run: `pnpm verify`, the browser suites, anything that needs a server or a database.
