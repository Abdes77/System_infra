# TUI17S03a, review

Reviewer: an independent Claude session that did not see the work (docs/REQUIREMENTS.md section 12).

Reviewed: `git diff 3237dda88 b6fac9ff2`, repaired on top of HEAD 01f9b7901 in `/home/user/wt-b`. Nothing is committed.

Six faults found and repaired: one that matters to a member's rights, one that left stale rows, four small ones. The types, the polling rules and the merging held.

## Found and repaired

1. **Serious: rows taken away came back.** After `NOT_FOUND` or `FORBIDDEN` the hooks only hid the rows and kept them in the cache. When the next read failed for another reason (a 500, no network), that error replaced the refusal and the customer's messages and reply options were shown again. A refusal now empties the cache entries (`orForget` in `pages.ts`), also for the reads in `useQuiet` (lead, conversations, reply options, files).
   Test: `polling.test.tsx`, "what a refusal took away does not come back when the next read only fails".
2. **Medium: a refused older page left the rows on screen** until the next poll, up to 60 s. They now go at once.
   Test: `merge.test.tsx`, "are gone at once when an older page is refused as not the member's any more".
3. **Medium: the feed's `all` or `reset` was lost while an older page was loading.** Both use one cache entry, so the second request joined the first and the loaded older rows were never read again; a deleted message stayed. The load under way is now ended and all pages are read again, one further than before so that the press is not lost.
   Test: `merge.test.tsx`, "the feed's `all` during the load of an older page reads all of them again after it".
4. **Small: `live/later.ts` and `use()`.** The message is "This library called use() to suspend in a previous render but did not call use() when it finished". It is a real misuse of React's rule: the component suspended with `use()`, and once the chunk was there it was drawn without it. I found no wrong output from it. The hooks now always go through `use()`, on a promise marked as fulfilled, so nothing suspends a second time.
   Tests: `later.test.tsx`, "loads once ..." (now also: React logs nothing) and "loaded by a call first, a hook drawn after it does not suspend".
5. **Small: a later chunk that fails to load** showed "This block failed to display" instead of "could not be loaded. Check the connection and reload the page". It now throws `BlockChunkError`, which the boundary knows.
   Test: `later.test.tsx`, "a block whose layer could not be loaded says so, and is drawn when it is opened again".
6. **Small: "No queryFn was passed"** in development, twice per drawing. It was noise, not a wrong result: those two entries are only filled from outside. They now carry `skipToken`.
   Test: `merge.test.tsx`, "cause no complaint of React or React Query".

**The stand-in** differed from `packages/server/src/inbox/leads.ts` in three ways, now corrected:
- The unread list orders equal times by the larger id first; the stand-in used the smaller.
- The server fills an unread page past leads the member may not read, and its cursor never names one. The stand-in gave empty pages with a cursor for them. An empty page with a cursor comes only when the server has looked through 1000 unread leads and none met the filter; the new option `unreadScan` sets that number.
- An older message no longer moves a conversation's time back. This one has no test of its own.

Tests for the first two: `merge.test.tsx`, "the unread list keeps every one ..." and "unread leads the member may not read leave no gap and no cursor". The three existing tests of empty pages now use leads of a colleague under `assignee` and `unreadOnly` instead of unreadable leads; their assertions are unchanged.

Each new test failed before its repair, except "loaded by a call first ...", which guards the new code.

## Looked at and left

- **Is a block stuck after a failed chunk?** It keeps its placeholder until it is opened again (another page and back) or its settings change, as every block with a failed chunk does. Within 5 s of the failure, opening it again fails at once without a new request; that wait stops React from asking in a loop. There is no "try again" button.
- **Merging:** read by hand and through the tests for rows pushed off, moved to the top, equal times, gaps, crossing reads and a restarted list. No loss or doubling found beyond 3.
- **Older rows:** a lead or message below the newest page that is deleted, or that this member alone may no longer read, stays until the pages are read again. That is the brief's rule. New rights (`permissionsVersion`) do empty everything.
- **Polling:** counts per minute, hidden tab, return, the 5 s follow-up and the 3 s period match the brief.
- **Nothing on the device:** the device copy takes only keys that start with `records`; the inbox keys do not. No browser storage in `src/data`.
- **Not repaired:** if a role hides the lead's `last_message_at`, all times in the unread list are empty and merging can drop loaded rows until they are loaded again. The normal list sorts by that field.

## Files changed

- `packages/runtime/src/data/inbox/access.ts`
- `packages/runtime/src/data/inbox/pages.ts`
- `packages/runtime/src/data/live/later.ts`
- `packages/runtime/test/inbox/merge.test.tsx`
- `packages/runtime/test/inbox/polling.test.tsx`
- `packages/runtime/test/inbox/stand-in.ts`
- `packages/runtime/test/live/later.test.tsx`

No frozen contract file changed. Nothing was copied from elsewhere.

## Commands

- `pnpm vitest run --project browser` on `packages/runtime/test/{inbox,live,data,meetings,device}` and `packages/blocks/test`: 106 files, 1427 tests passed. An earlier run of the same, beside `pnpm check`, had one failure: the first item under "For later steps".
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0 each.
- `pnpm bundle:report`: exit 0, no parser in the shell.

Shell after: 331.5 kB

That is HEAD with all later steps; without this review's changes it is 331.46 kB, so the review adds 0.04 kB. The builder measured 324.17 kB for this step alone.

## For later steps

- **`packages/runtime/test/inbox/conversation-renders.test.tsx` fails when run alone**: "mountBlock: "inboxConversation" was not drawn", in every one of 16 runs. Three of these were with the original versions of all the files the test loads that I changed, so this review did not cause it. In the full run it passed once and once timed out at 5 s. Probable cause, not proven: `mountBlock` gives up before the block's chunks are transformed; `mount-inbox.tsx` avoids that by importing `access.ts` first.
- **The shell is over the track's limit**: 331.5 kB at HEAD against 325.26. The reports of the later steps show it passing the limit; S18 and S20 are said to fail on it.
- **`send` is typed as never rejecting**, but a call made while the later chunk cannot be loaded rejects with the raw load error. It needs a block that calls without having drawn a hook of the layer first; I did not look for one.
- `apps/client/src/page-chunk.tsx` uses `use()` in the same conditional way as fault 4. It is older than this track.

## Not checked

- The full `pnpm verify`, K1, K2, every Playwright suite and every node project: not run, as ordered.
- The hooks against the real server. The stand-in was compared with the server's code by reading: the leads and reply options closely, the writes and drafts only in part.
- Loading, and failing to load, the later chunk in a real browser, including whether a browser asks again for a file that failed once.
- The shell size of this step alone with the repairs.
- The later steps' own code, beyond what these interfaces touch.
