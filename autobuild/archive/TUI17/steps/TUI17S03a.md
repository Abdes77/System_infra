# TUI17S03a · The inbox data layer 1: all types, the shared helpers, reads, polling and merging

> Rule 16 in your built-in instructions may be an old text ("no new UI"). It is out of date: rule 16 as it stands in `autobuild/RULES.md` holds. This step builds its screens.
>
> Builder and reviewer: do not run the full `pnpm verify`; the commands under "Done when" are the proof for this step. The next full run is in S16.

## Outcome

The types of `useInbox()` are complete and final: S03b and S06 to S12 build against them without changing them. The reads work,
cost no more than they must, and lose no message. The helpers both halves need (polling the newest page, one id per unchanged input, a store) exist once.

## Read

- `autobuild/SPEC.md` section 2 facts 1 to 8 and 13 to 15; QU17.2, QU17.3
- `packages/blocks/src/inbox.ts`, `packages/runtime/src/data/inbox.ts` (S02b); `packages/blocks/src/inbox/keyed-type.ts`
- `packages/runtime/src/data/cache.ts` lines 1 to 100 (how the feed switches polling off), `errors.ts`, `keys.ts` lines 56 to 75, `timeline.ts` lines 1 to 120; `feed.ts` lines 60 to 105 and 168 to 300 (`onFeed`, `ofTenant`)
- `packages/api-contract/src/contract/inbox.ts` lines 140 to 190 and 334 to 516; `packages/api-contract/src/contract/files.ts` lines 85 to 140
- Tests to follow: `packages/runtime/test/timeline.test.tsx`, `packages/runtime/test/data/polling.test.tsx`

## Owns

- `packages/blocks/src/inbox.ts`; `packages/runtime/src/data/inbox.ts`, `packages/runtime/src/data/inbox/**`, `packages/runtime/src/data/live/**` (new); new lines under `inboxPrefix` in `keys.ts`
- `packages/runtime/test/inbox/{stand-in.ts,polling.test.tsx,merge.test.tsx,types.test.ts}`, `packages/runtime/test/live/{newest-page.test.tsx,attempts.test.ts,memory.test.tsx}` (new)

## Do not change

- `hooks.ts`, `RuntimeDataProvider.tsx`, `cache.ts`, `feed.ts`, the catalogs, `packages/blocks/src/meetings*`.

## Interfaces

Types in `packages/blocks/src/inbox.ts`, written out in full now (item types equal the API contract's, tied by a type test as `TIMELINE_ENTRY_MATCHES_CONTRACT`):

```
InboxRefusal extends BlockDataError { refusal: string; noAnswer: boolean }   // refusal: first issue's code, else reason, else code
InboxLeadItem, InboxMessageItem, InboxConversationItem, InboxReplyOptions, InboxFile      // = contract
InboxLeadFilter { channel?: string; assignee?: string | null; unreadOnly?: boolean }
InboxTemplate { name; language; params: string[] | Record<string, string>; preview: string | null }   // preview: only for the screen, never sent
InboxInput = { conversationId; text } | { conversationId; template: InboxTemplate }
InboxAttempt { commandId; input: InboxInput; at; state: 'sending' | 'unknown' }
InboxDraft { text; conversationId: string | null; template: { name; language; values: Record<string, string> } | null; edits: Record<messageId, string> }
InboxSendResult = { result: 'sent' } | { result: 'refused'; error: InboxRefusal } | { result: 'unknown' }
InboxAiState { aiState: <the contract's enum>; pausedUntil: string | null }   // release has no pausedUntil in its answer: null, the options are read again
InboxDraftResult = { result: 'sent' | 'replaced' | 'discarded' | 'draft' } | { result: 'refused'; error: InboxRefusal }
useInbox(): null | {
  ai, files, mayCustomize                                                                               // from S02b
  useLeads(): { status, items, error, filter, setFilter(f), hasMore, loadingMore, loadMore(), refetch() }
  useLead(leadId): { status, row, error, refetch() }
  useTimeline(leadId): { status, messages /* oldest first */, attempts, error, hasOlder, loadingOlder, loadOlder(), refetch(),
                         newestInbound: { conversationId, messageId } | null, unread: boolean | null }
  useConversations(leadId): { status, items, error, refetch() }
  useReplyOptions(conversationId | null): { status, options, error, refetch() }
  useDraft(leadId): [InboxDraft, (patch: Partial<InboxDraft>) => void]
  send(leadId, input: InboxInput), repeat(leadId, commandId): Promise<InboxSendResult>
  retry(leadId, messageId): Promise<void>; markRead(leadId): Promise<void>
  setStatus(item, status), assign(item, userId | null): Promise<InboxConversationItem>
  assignLead(row, userId | null): Promise<RecordRow>
  takeOver?(leadId, conversationId, until?: 'released'), release?(leadId, conversationId): Promise<InboxAiState>    // absent without `ai`
  approveDraft?(leadId, messageId, text?), discardDraft?(leadId, messageId): Promise<InboxDraftResult>              // absent without `ai`
  useFiles?(messageId | null): { status, files, error, refetch() }; fileLink?(messageId, fileId, inline?): Promise<{ url }>   // absent without `files`
}
```

This step fills all `use...` reads but `useDraft` and `useFiles`; `attempts` stays empty. The writes, `useDraft` and the files come in S03b: until then they reject with `not_built` and nobody calls them. The report says so.

**`data/live/`**, used by both halves, knowing neither: `newest-page.ts` (one query polled by the rules below), `attempts.ts` (one id per unchanged input, `noAnswer(error)`), `memory.ts` (the store of S03b and S04).
- `noAnswer(error)` is false only for a refusal that names its cause: `VALIDATION`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `UNAUTHENTICATED`, `SIGNIN_REQUIRED`, `TENANT_LOCKED`, `TENANT_READ_ONLY`, `RATE_LIMITED`, `QUOTA_EXCEEDED`, `NETWORK_NOT_ALLOWED`, `REFRESH_REQUIRED`. **Everything else is "not known"**: a 5xx, `TENANT_BUSY`, `SERVICE_UNAVAILABLE`, `TENANT_MOVING`, an unknown code, no HTTP answer.
- `memory.ts`: a store per `QueryClient` in a `WeakMap` (as `freshUntil` in `cache.ts`), keyed by tenant, user and a name, emptied by `onRuntimeCacheCleared` too, readable with `useSyncExternalStore`. `clearRuntimeCache` has no caller in the apps today; a new client after sign-in starts empty by itself.

**Polling** (QU17.3): only the newest page of the list (25) and of the open timeline (50) is ever polled. **Every other query of these layers sets `refetchInterval: false` and `refetchOnWindowFocus: false`** (the client's defaults poll everything every 30 s), `useLead` included.
- Without the feed every 30 s. With it (`feedPolling(client)`; the defaults switch polling and focus re-reads off then, so set both on this query): a change of the lead, conversation or message type (`onFeed`) reads it, and once more after 5 s (one timer; changes meanwhile fall into it); beside that every 60 s, because delivery and unread are not in the feed.
- While an outgoing message on screen is `staged`, `queued` or `sending`: every 3 s for at most 60 s.
- A hidden tab reads nothing, also on a feed answer; coming back reads once. No read runs on a page without these blocks.
- `conversations.list` (filtered by the lead field, all pages), the lead and `replyOptions` are read on opening, after the member's own change, and when the newest page or the feed shows a change.

**Merging**: the pages live in the query cache (so new rights drop them), the newest page is put into them by id:
- a row pushed off the end of the newest page is **kept**; a row missing **inside** its range is **dropped** (a discarded draft); a newest page that shares no row with the one before starts again at the top;
- older pages are read again only on `invalid_cursor` (start at the top, keep what is shown until the new page is there), the feed's `all` or `reset`, or the member's own change to a row in them;
- a short or empty page of the list with a cursor goes on loading by itself until it has a row or has read three pages.

`unread` of a lead comes from the cached list item; without one it is null. The list's filter and depth are kept in the store.

**Stand-in** `packages/runtime/test/inbox/stand-in.ts`, used by S03b to S12: an in-memory inbox behind the same client shape (leads, conversations on every kind, messages, windows, templates, drafts, holds, files, `commandId` memory) with levers: lose the next answer of a procedure after its effect; **answer 500 after the effect**; refuse the next with a code; a customer writes; set a delivery state; close a window; a colleague holds, discards a draft or changes a version; a feed answer; a call counter.

## Done when

- `pnpm test packages/runtime/test/inbox packages/runtime/test/live packages/runtime/test/data` passes
- `polling.test.tsx` (KU17.1, fake time, one quiet minute): list 2 `leads.list` without the feed and 1 with it; conversation 2 `leads.timeline` and 1; nothing else, `useLead`, `useConversations` and `useReplyOptions` mounted; 0 hidden; the same with 500 messages loaded; 3 s while queued, ended after 60 s
- `merge.test.tsx`: one new message with two pages loaded loses none; 60 new ones after a hidden time; a discarded draft goes; the rows go when the rights change; `invalid_cursor`; short and empty pages; a changed filter
- `attempts.test.ts`: every code of the list above and an unknown one, a 500, a network failure; `memory.test.tsx`: unmount and a new client, nothing there; `newest-page.test.tsx`: feed, hidden tab, focus, the 5 s follow-up
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0

## Out of scope

- Writes, drafts, attempts, files (S03b); markup and texts (S05 on). Search in the inbox: `leads.list` has none and none is built.
