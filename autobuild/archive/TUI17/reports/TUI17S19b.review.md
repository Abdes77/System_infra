# TUI17S19b: review of the read-ahead of the inbox and the meetings

Reviewer: an independent Claude session that did not see the work (docs/REQUIREMENTS.md section 12).

Reviewed: `git diff HEAD~1 HEAD` at caec7c417. The repairs below are part of the step's commit 511f717cf; that commit differs from what was reviewed only by the last section.

## Found and repaired

Each behavioural repair has a test that was red before it.

1. **Medium.** `data/inbox/layer.ts` (`listKeys`): a write did not reach a list that was only being
   read ahead, since the lists were found by their loaded rows. A lead marked read between the hover
   and the click was shown unread again, until the next poll (30 s, with the feed 60 s) when the
   block joined that read. Now every list, loaded or on its way, is found; the read is dropped.
2. **Medium.** `data/meetings/access.ts` (`rereadBookings`): the same for a meeting booked or
   cancelled while the coming meetings were read ahead; an invalidation leaves a first read under
   way alone. It is cancelled first now.
3. **Medium.** `data/inbox/pages.ts`, `data/meetings/access.ts`: without a connection the read-ahead
   was paused, not failed, and the click waits for it: Inbox and Meetings did not open at all until
   the connection was back; before the change they opened and showed their loading state. The two
   reads now fail at once (`AHEAD` in `data/ahead.ts`).
4. **Medium.** `nav/prefetch.ts`: a block inside a hidden block, or inside one whose feature is off,
   was read although the page never draws it. The declared `data` had this fault before the change;
   both are repaired by the same walk.
5. **Low.** `nav/RuntimeShell.tsx`: a finger that scrolls the menu fires `pointerover`, so a device
   without hover asked more than before the change. A touch now starts only what it did before; the
   tap reads the rest.
6. **Low.** `data/meetings/access.ts` (`askZone`): a click shortly after the hover did not wait for
   the zone the hover had asked for, so the block was drawn without it: the second loading state the
   change is there to avoid. All who ask at once now share one question.
7. **Low.** `data/inbox/sending.ts` (`retry`): with the user in the keys, a "Retry" of the next
   member in a kept client joined the one of the member before, whose result went under the other
   key. The run is now named by tenant and user, as `cancel` of the meetings is.
8. **Tests that proved nothing.** In `ahead.test.tsx` the pages of one lead and of one booking had
   their settings nested wrongly, so they never opened and "asks nothing" was always true. The call
   in `warm.ts` had no test (fault e stayed green). The name `inbox` had none. The device test held
   no real record under the inbox entry `row`. All four repaired.

`docs/BLOCKS.md` names the optional field `ahead` beside `data`.

## Planted faults, each taken out again

| Fault | Red test |
|---|---|
| (a) leads key, or the whole prefix, without the user | `nav/ahead` "shows nothing that was read ahead for one member to the next", "every entry of the inbox names the member" (new) |
| (a) files key without the user | `nav/ahead` "every entry of the inbox names the member" (new) |
| (a) read-ahead under another user, inbox and meetings | `nav/ahead` "asks once what the list asks", "asks once what the block asks" |
| (b) feature not asked; page that does not open | `nav/ahead` "nothing for a page that does not open, without the feature, or without a user"; `nav/load-page` |
| (b) block inside a hidden one | `nav/ahead` "is not read: neither inside a hidden block..." (new) |
| (c) failure rejects | `nav/ahead` "says nothing about a read that is refused/failed/lost", "one that throws is not heard of" |
| (d) other limit; first filter always | `nav/ahead` "asks once what the list asks", "reads the list as the member left it" |
| (e) warm-up reads ahead | none at first; now `nav/warm` "leaves what a block reads beside records..." (new) |
| one booking reads the list | none at first; now `nav/ahead` "asks nothing for the block of one booking" (repaired), `nav/ahead-names` (new) |
| an offered name is another than the block's | `nav/ahead-names` (new) |
| aborted read is kept | `inbox/merge`, `inbox/send-once`, `nav/ahead` |
| inbox record written to the device | none at first; now `device/persist` "nothing of the inbox..." (made stronger) |
| `changes.ts` conversations under another user | `inbox/conversation-header` |
| each of repairs 1, 2, 3, 5, 6, 7 taken back | its new test in `nav/ahead` or `render/prefetch` |

## Judged right

- `nav/` imports only `data/ahead.ts` and names no inbox or meeting. `ahead` is optional, checked by
  `defineBlock`, documented in `docs/HOWTO.md`. The blocks still read only through their hooks.
- Callers. `prefetchPage`: `RuntimeShell` (hover, focus) and `warmApp` (`wide`). `loadPage`: only
  `apps/client/src/page-data.ts`, which returns first for no `me`, a locked workspace, a start from the
  device copy, and offline use without a connection. `startPage` is private; `warmApp`: `AppRuntime`.
  All pass `openablePage` and the feature of the block. The features of the three blocks are those
  their data layer asks for.
- Procedure, input and key of the read-ahead and of the hook come from one function each (`leadsOf`,
  `readNewest`, `readUpcoming`), with the filter the member left.
- Two users: every key of the inbox is built from `inboxPrefix(tenantId, userId)`; `findAll`,
  `setQueriesData` and the invalidations use the same. `memoryOf` is by tenant and user. The feed's
  `all` and `reset` match the tenant as second part, still true. The device copy takes only keys of
  five parts under `records`. The client app also makes a new query client for another user.
- New rights or an emptied cache abort a read under way and keep nothing of it; a changed filter has
  its own key; a block that mounts meanwhile joins the read.

## Open

- A block in a tab that is not open is still read ahead, as its declared `data` always was: `nav/`
  does not know which tab opens. No page of the CRM template was seen to do this with the inbox or the
  meetings; not repaired, since it needs a new member of the block contract.
- The first `pnpm kpi:k6 --gate` ended without a reading: `e2e/perf/warm-start.spec.ts` timed out once
  at 15 s (line 77) in the warm runs. The same time-out was recorded twice before this change
  (`autobuild/FINDINGS.md`, 22 and 23 December). The next gate run passed, and so did the repeats
  listed below. The cause is not known; the parent commit was not run for comparison.

## Changed files

- `docs/BLOCKS.md`
- `packages/runtime/src/data/ahead.ts`
- `packages/runtime/src/data/inbox/layer.ts`
- `packages/runtime/src/data/inbox/pages.ts`
- `packages/runtime/src/data/inbox/sending.ts`
- `packages/runtime/src/data/meetings/access.ts`
- `packages/runtime/src/nav/RuntimeShell.tsx`
- `packages/runtime/src/nav/prefetch.ts`
- `packages/runtime/test/device/persist.test.ts`
- `packages/runtime/test/nav/ahead.test.tsx`
- `packages/runtime/test/nav/ahead-names.test.ts` (new)
- `packages/runtime/test/nav/warm.test.tsx`
- `packages/runtime/test/render/prefetch.test.tsx`
- `autobuild/reports/TUI17S19b.review.md` (this report)

No file under a `test/contract` folder was changed.

## What was run

- `pnpm test packages/runtime packages/blocks apps/client packages/builder`: before the repairs 4007
  passed; after them 4021 passed (256 files).
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: each exit 0.
- `pnpm bundle:report`: `shellKb` 321.96 (at most 323.62).
- `pnpm test:e2e e2e/inbox.spec.ts e2e/home.spec.ts e2e/navigation.spec.ts e2e/device`: 18 passed.
- `pnpm kpi:k6 --gate`, first run: hovered p95 83.8 ms, visited p95 102.9 ms; exit 1 for the time-out
  of the warm-start spec (see Open).
- `pnpm kpi:k6 --gate`, second run: hovered p95 51.1 ms, visited p95 77.6 ms, 9 pages; target met,
  exit 0. `autobuild/kpi.json` and `docs/KPI_LOG.md` put back.
- `playwright test --config playwright.perf.config.ts warm-start --repeat-each 6`: 6 passed.
- The planted faults above, each with the tests of `packages/runtime` near it.
- Not run: the full `pnpm verify`.

## What was read

- The diff; `CLAUDE.md`; `autobuild/RULES.md`, "Rules for reviewers".
- In `packages/runtime/src`: `nav/prefetch.ts`, `nav/warm.ts`, `data/ahead.ts`, `data/inbox.ts`,
  `data/meetings.ts`, `data/keys.ts`, `data/cache.ts`, `data/inbox/` (all but `drafts.ts` in full),
  `data/live/` (all but `leaving.ts`), and parts of `nav/RuntimeShell.tsx`, `data/meetings/access.ts`,
  `data/feed.ts`, `data/RuntimeDataProvider.tsx`, `device/persist.ts`, `render/BlockTree.tsx`,
  `render/PageView.tsx`.
- `apps/client/src/page-data.ts`, part of `offline-view.ts`; the definitions and settings of the three
  blocks, part of `Boundary.tsx` and of the tabs block; `docs/HOWTO.md` and `docs/BLOCKS.md` in part.
- The tests and stand-ins named above, in part.

## Added by the track session after the review

Repair 5 is taken over in another place: `nav/RuntimeShell.tsx` is protected in this step (it belongs to the track TUI01). `prefetchPage` in `nav/prefetch.ts` now starts nothing beside records on a device that cannot hover (`(hover: none)`). Its test in `render/prefetch.test.tsx` was adjusted to that and was red with the rule taken out. `nav/RuntimeShell.tsx` is as in main.
