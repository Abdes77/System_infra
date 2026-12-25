# TUI17S19b · The pages Inbox and Meetings open at once after a hover

> Added on 24 December: the acceptance (S20) measured K6 at 417.4 ms for pages that were only hovered before; at most 150. Main alone: 54.6 ms.

## Outcome

After a hover on their menu item the pages Inbox and Meetings open as fast as every other page. Nothing else a person sees changes, and nothing one user read is ever drawn for the next.

## Read

- `packages/runtime/src/nav/prefetch.ts` and `warm.ts`; `packages/runtime/src/data/{inbox,meetings}.ts`, `data/live/later.ts`, `data/inbox/{keys,pages,access}.ts`, `data/meetings/access.ts`; `packages/blocks/src/contract.ts` (`BlockDefinition`)

## The cause

The data code of the two and their first read begin only when the block is drawn: it shows as loading a second time, and React holds the content back for 300 ms after that.

## Build

1. `BlockDefinition` gets the optional `ahead(settings)`: the names of the reads beside records the block begins with (`docs/HOWTO.md`, "Add a block"). `inboxLeads`, `inboxConversation` (its code only) and `meetings` (not with `bookingId`) name theirs.
2. `packages/runtime/src/data/ahead.ts`: `offerAhead(name, read)` and `readAhead(name, input, staleTime)`, which never rejects. The inbox and the meetings offer their reads there.
3. `startPage()` calls it for every block that has one, beside `loadBlock(def)`. The navigation learns nothing about the inbox (the chain session's ruling under order 88: this one generic call is allowed in this branch).
4. The warm-up after the start reads none of them (`wide`): no request more than today without a hover.
5. The keys of the inbox hold the user id, as those of the meetings do (order 387).

## Conditions

- Asks nothing the click would not ask: same procedure, same input, same key, so that the click finds it. Nothing for a page that does not open for this user or whose feature is off.
- Refused, failed or lost: silent, and the block asks as before.

## Done when

- `packages/runtime/test/nav/ahead.test.tsx` proves the conditions for both; the tests of blocks, runtime, client and builder pass
- `pnpm test:perf`: visited and hovered p95 at most 150 ms with 9 pages; the shell at most 323.62 kB
- typecheck, lint and check exit 0

## Out of scope

- Any other change of the navigation (TUI01); reading a lead's messages ahead.
