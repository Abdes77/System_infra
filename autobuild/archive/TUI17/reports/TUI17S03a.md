STATUS: DONE

# TUI17S03a: the types of `useInbox()`, its reads, polling and merging

Shell after: 324.17 kB (322.05 before this step, limit for the track 325.26). **This is above the 324 that was named as the mark**; see "The shell".

## What exists now

- `packages/blocks/src/inbox.ts`: all types of `useInbox()`, final.
- `packages/runtime/src/data/live/`, for both halves: `newest-page.ts` (`useNewestPage`, `useFeedChange`, `feedNames`, `QUIET`), `attempts.ts` (`noAnswer`, `toRefusal`, `asked`, `attemptFor`), `memory.ts` (`memoryOf`, `useMemory`), and `later.ts` (not in the brief, see Deviations).
- `packages/runtime/src/data/inbox.ts` (in the shell: which members there are), `inbox/access.ts` (what they do, a chunk of 3.64 kB), `inbox/pages.ts` (pages and merging).
- Working: `useLeads`, `useLead`, `useTimeline`, `useConversations`, `useReplyOptions`.
- **Not built, as the brief orders:** every write rejects with `not_built`; `useDraft` and `useFiles` are hooks, so they throw it. `attempts` is always empty. Nobody calls them yet; S03b fills them.
- Tests: `test/inbox/stand-in.ts` with all levers of the brief (also `holdNext`, an answer that waits, and `hideLead`), and `test/inbox/mount-inbox.tsx`, which mounts the hooks without a block.

## Done when

1. `pnpm test --project browser packages/runtime/test/inbox packages/runtime/test/live packages/runtime/test/data`

       Test Files  21 passed (21)
            Tests  213 passed (213)

   All of these files are in the `browser` project; none was left out.
2. `polling.test.tsx`: list 2 reads and 1 with the feed; one lead 2 and 1, nothing else, with `useLead`, `useConversations` and `useReplyOptions` mounted; 0 hidden, one on return; the same with 500 messages; every 3 s while staged, queued or sending, ended after 60 s.
3. `merge.test.tsx`: one new message with two pages loaded; 60 new ones after a hidden time; a discarded draft; changed rights, also with the old answer arriving late; `invalid_cursor`; short and empty pages; a changed filter.
4. `attempts.test.ts` (12 named codes, `TENANT_BUSY`, `SERVICE_UNAVAILABLE`, `TENANT_MOVING`, an unknown code, a 500, a 502, network, abort, time-out), `memory.test.tsx`, `newest-page.test.tsx`: pass. Also `later.test.tsx`.
5. `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0 each (`check ok`, `selftest ok: 227 fixtures of 37 checks`). Run directly, not through `tools/verify.mjs --only`: that first runs `tools/db/ensure.mjs`, which runs `pnpm db:setup` when a role or database is missing, and the database is shared.

Also: `pnpm test --project browser packages/runtime/test packages/blocks/test`: 105 files, 1572 tests passed. `pnpm bundle:report`: exit 0, no parser in the shell.

Eight faults put into the code one at a time: seven were caught at once. The eighth (an older page arriving after the list had started again) was not, so a test was added that catches it. The rights test found a real fault while building: the rows stayed on screen after new rights, because the component was not drawn again. Repaired in `pages.ts`.

## The shell

- With everything in the shell it was 325.49 kB, over the limit. So what the members do is already loaded later.
- Of the remaining 2.12 kB, about 0.4 is the seam (`inbox.ts`, `later.ts`; measured with an empty chunk). Most of the rest appears because the bundler splits shared code, mainly React Query, into more files once a later chunk also uses it (that import alone: about 1.4 kB more). It is not inbox code.
- S03b's code goes into the later chunk and should add little. S04 should use `later()` for the meetings in the same way, which also keeps `@erp/formula/dates` out of the shell. Neither was measured.
- If more must go: a build setting that keeps React Query in one file could win back part of it. Not tried; the build configuration is not this step's.

## For the next steps

- The first use of an inbox hook suspends until the chunk is there. `BlockBoundary` has the `Suspense`, so blocks need nothing; a test that mounts hooks alone needs one (`mount-inbox.tsx` has it). It costs one more request the first time an inbox block opens.
- `error` can stand beside `status: 'success'`: a failed repeat keeps what is shown. Only `NOT_FOUND` and `FORBIDDEN` empty it.
- The hooks call `usePageScope()` to find the types, so they work only on a page.
- Without the feed, a colleague's change that touches no message (status, assignee, a hold) shows only on the next opening or the next new message. That follows the brief's rule.

## Existing code (rule 14)

No search: platform glue. Reused: TanStack Query (`hashKey` compares inputs), `keyedType`, `usePageScope`, `onFeed`, `feedPolling`, `onRuntimeCacheCleared`, `toDataError`, `newId`. Nothing copied.

Deviations:

- `live/later.ts` and the chunk `inbox/access.ts` are not in the brief; reason above.
- "Shares no row": a row counts as shared only when it also stands at the same time in both pages. A lead that moved to the top is in both although leads nobody read lie between; by id alone they would be lost.
- `invalid_cursor`, `all` and `reset` read the pages again down to as many rows as were shown, then replace them at once, instead of falling back to one page.
- With the feed, `useConversations`, `useLead` and `useReplyOptions` read again only when it names their own rows.
- A list that started again, or left the cache, reads by itself down to the depth the member had asked for.
- Two existing tests changed. `test/inbox/provider.test.tsx`: three `toEqual` on the inbox became `toMatchObject`, because it now has functions; new assertions say that the AI and file members are absent without their feature. `test/data/storage.test.tsx` read `src/data` as a flat folder and failed on the new subfolders; it now reads them too, so it checks more.
- Five choices are in `docs/DECISIONS.md` (one line).

Skipped:

- Not run, as ordered for this worktree: the full `pnpm verify`, K1, K2, every browser (Playwright) suite, every node project. No `docs/HUMAN_TODO.md` entry: nothing is needed from a person.
- Not checked: the chunk's loading in a real browser, and the reads against the real server. The stand-in follows the server's code as read; no test compares the two.

## In the main tree (added by the orchestrator, 24 December 2026)

Built in a side worktree, applied here on top of S02b's review. `pnpm typecheck` (47 of 47) and `pnpm lint` exit 0; `pnpm exec vitest run --project browser packages/runtime/test`: 81 files, 1533 tests passed.

Shell before: 332.34 kB. Shell after: 334.34 kB. At most 335.53 (main at 3dc414200 is 331.53); the numbers further up are from before main was merged.
