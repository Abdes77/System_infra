VERDICT: APPROVED

# TUI01, merge of main (1cc33ca42) and 0753bcb72: review of the client half

Independent review, 24 December 2026, in the worktree `review-b` (HEAD 46f9c4acb; the code is that of 520c91500). Subject: `apps/client`, `packages/runtime`, `e2e`. Nothing was committed or pushed; product code is unchanged.

The product code of the merge is right in this half: no line of main is lost, the gate, the locked check, the offline order, the runtime's key, the cache owner and the sign-out do what MERGE1.md says. No finding is a MUST. Five guarding lines had no test (finding 1); the tests are written and are in `autobuild/reports/TUI01-merge1-client.tests.patch`, which should be applied.

## Findings

### 1. SHOULD: five guarding lines could be removed and every test passed

Cause: the tests of both sides never reach these lines. None was created by the merge (four lines are main's or older, one is the track's), but this merge is where they meet. Each was planted as a fault and all 33 files of `apps/client/test` passed:

| Line | What it guards | Scenario that went unseen |
| --- | --- | --- |
| `apps/client/src/page-data.ts:91` (`lockedModuleOf` before `loadPage`) | nothing of a locked module's page is read | The loader of `/p/<page of a locked module>` reads the page's lists. The existing test ("stands in the place of its page ...") has no such page in its configuration, so nothing could be read in any case. |
| `apps/client/src/page-data.ts:92` (`\|\| isAway()`) | a loader does not wait without a connection | With a shell on screen and offline use without a connection, a click on a page link waits in the loader until the connection returns. |
| `apps/client/src/views/shell.tsx:191` (`key` of `AppRuntime`) | another user gets a runtime of their own | Somebody else signs in in another tab; this tab's next `me` names them; the rows read for the first user stay on screen. |
| `apps/client/src/page-data.ts:43` (`runtime?.owner !== ownerOf(me)`) | the runtime's client is never another user's | The same scenario: the new runtime is handed the first user's client and draws their rows. |
| `apps/client/src/views/shell.tsx:162` (`\|\| waiting`) | nothing is drawn for the next user while the offline use before ends | The shell is drawn for the next user with a client that the page loader does not know. |

Tests added (in the patch), each seen to FAIL with its fault and pass without:
- `page-data-pages.test.tsx` "(g) the page of a locked module reads nothing, from another page and on a first load".
- `page-data-pages.test.tsx` "(h) another user in the same page gets a runtime of their own ..." (fails for the key and for the owner).
- `offline-start.test.ts` "with the runtime's client held, the loader of a page waits for nothing while the connection is away".
- `offline-start.test.ts` "draws nothing for the next user, even with their configuration there, until the offline use before has ended".

### 2. SHOULD: keep `merge1-review.wip.patch` (it is in the tests patch)

Applied cleanly; `shell-entries.test.tsx` passed 3 of 3 runs (18 tests). The merger's own test (0753bcb72) only asks for some `[role="alert"]` and no "Page not found". Planted fault: the button "Try again" of `screens.tsx:75` does nothing. The merger's test passed; with the addition it failed. The addition also pins that the words are the page's own inside the shell, that the address stays, and that another try asks `me.get` exactly once while `onlineManager` still says offline. Keep.

### 3. SHOULD (the track's, not the merge's): "Page not found" for a moment after a click on "Settings" in the side menu

Cause: `packages/runtime/src/nav/RuntimeShell.tsx:49-52` sends every menu entry through the runtime's `navigate`; `apps/client/src/views/shell.tsx:124-138` then sets `ahead`, and `shownHref` (`shell.tsx:32-36`) gives the runtime the new address at once. The route of `/settings` (or `/module/<key>`) still loads its chunk and data, so the router keeps the route of `/p/<id>` on screen, and `RuntimePage` (`apps/client/src/router.tsx:173-178`) draws `PageView` for the address `/settings`: `PageNotFound`.
Scenario (probe, run, not kept): on `/p/<page>` click the link "Settings" of the side menu. Screen states recorded: `/settings ... "Page not found"`, then the settings page. It lasts as long as the chunk of the screen takes (the first click of a session, longer on a slow connection). The same code is on d67d88710, before the merge. QDSN.8 says the previous content stays.

### 4. NOTE: `askAnew` asks the server also while `takesCache()` says nobody is there, and has no time limit

`apps/client/src/gate.ts:46-54`. Main's `read` (`router.tsx:91-94`) takes the cache after a start without a connection and while away; the gate asks `me.get` all the same. In a network that swallows requests (the case the connection's probe exists for) the loader of a screen (`screens.tsx:98`) and the page (`screens.tsx:61`) wait as long as the browser does, not "at once". Only for a `me` without `shell` (a copy a device kept from before this version), so it ends with the first answer of the server.

### 5. NOTE: without a connection two things still wait until it returns

- A screen whose `me` has `shell`: its `loadData` is a query of the default network mode, which TanStack Query holds back, so the route shows its pending text until the connection is back. Seen in fault F9a. It is as on main for the same pages (`ConnectionsPage.load()` there), so the merger's repair covers only the kept `me` without `shell`.
- The module page (`apps/client/src/views/module.tsx:70-77`): `shell.module` is held back the same way; the skeleton stays. Not an error, not an end either.

### 6. NOTE: two tests failed once on a busy machine

First full run (load average 8, the other reviewer's suites): `page-data-chunks.test.tsx:500` (connections: `chunkRequests` not yet 1 right after `go`) and `page-data-builder.test.tsx:358`. Both passed in 3 runs alone, in 2 runs on an empty transform cache and in the second full run. `page-data-chunks` has the cause MERGE1.md names for `page-data-settings` (mismatch 2): the connections page is a screen whose own file is a chunk before the held module, and the test asserts at once. It was not repaired there.

### 7. NOTE: smaller things

- `page-data-settings.test.tsx:451`: the wait (`vi.waitFor`) now applies to all four pages, though only staff access needs it. Still exactly one call; explained.
- Lines removed from main's side: all explained. `router.tsx`: one import line, joined with ours. `page-data-settings.test.tsx`: two comment lines and the assertion above. Every `it`/`test`/`describe` name of main in `apps/client`, `packages/runtime` and `e2e` is in the merge (1,719 names; none missing, no `skip`/`only`). No test file of main is missing. The ten entries of main's hard-coded user menu all have an entry registered on the server; main added no route and no menu line since the merge base (4af85186c).
- `apps/client/src/views/billing/billing.tsx:136`: the sign-out of the locked layout passes no `before`, so push is not turned off there. As on main and before it.
- MERGE1.md says the branch was pushed up to 0753bcb72 before any review. A push to the track's branch ships nothing, but the rule of REQUIREMENTS section 12 was not waited for.

## What was asked, answered

- A page without the right: no. The gate reads only `me.shell`; `unknown` never opens, `closed` is "Page not found", a locked screen or page draws the module page and reads none of its data (F2a-c, F3a-b, F9a-b).
- While locked (workspace): no. The guard goes to `/billing`, the locked layout is outside the runtime (F7, F8).
- After sign-out: the cache is cleared and the callers stop when the user declines; `before` runs only once it is certain (F6a-d).
- A second person in the same browser: the runtime's key and the owner of its client hold (finding 1 gives them a test); another user's client only after the offline use before ended (F4b, F5d).
- Waiting without an end or a loop: none from the merge beyond notes 4 and 5. `loadRuntimePage` calls itself only after an ending that has a limit of 2 s (`offline.ts:60`).

## Planted faults (one at a time, restored after each)

| Fault | Where | Test that failed |
| --- | --- | --- |
| F1 `askAnew` without `networkMode: 'always'` | gate.ts:49 | shell-entries "says at once ..." (time-out) |
| F2a no entry means `open` | gate.ts:34 | shell-entries, 3 tests |
| F2b no `shell` means `open` | gate.ts:30 | shell-entries 2, warm-start (w4) |
| F2c locked means `open` | gate.ts:35 | shell-entries, 2 tests |
| F3a locked check of the loader removed | page-data.ts:91 | NONE at first; now page-data-pages (g) |
| F3b locked page drawn as the page | router.tsx:177 | shell-entries "stands in the place ..." |
| F4a `isAway()` removed | page-data.ts:92 | NONE at first; now offline-start "with the runtime's client held ..." |
| F4b the ending is not awaited | page-data.ts:93 | offline-start "ends when somebody else signs in ..." |
| F4c `takesCache` always false | router.tsx:85 | offline-start "seeds the app from the copy ..." |
| F5a the runtime's `key` removed | shell.tsx:191 | NONE at first; now page-data-pages (h) |
| F5b the owner of the client ignored | page-data.ts:43 | NONE at first; now page-data-pages (h) |
| F5c `waiting` ignored in the return | shell.tsx:162 | NONE at first; now offline-start "draws nothing for the next user ..." |
| F5d a client while waiting | shell.tsx:140 | offline-start "hands the binding to the runtime ..." |
| F6a `before` not passed | shell.tsx:236 | sign-out "the menu of the shell (answer true)" |
| F6b a declined sign-out goes to `/login` | shell.tsx:236 | sign-out "the menu of the shell (answer false)" |
| F6c the cache is kept after sign-out | api.ts:364 | device-wipe "wipes every profile ... and clears the cache" |
| F6d `before` runs before the question | api.ts:355-356 | sign-out, 4 tests |
| F7 no locked layout | shell.tsx:171 | page-data-pages (e), page-data-settings |
| F8 no redirect to `/billing` | router.tsx:129 | 4 tests in 4 files |
| F9a data loaded for a closed screen | screens.tsx:100 | shell-entries, 3 tests |
| F9b a closed screen is drawn | screens.tsx:110 | shell-entries, 2 tests |
| W1 a failed read throws in the loader | screens.tsx:98 | shell-entries 2 (one only with the wip addition's line) |
| W2 "Try again" does nothing | screens.tsx:75 | NONE with the merger's test; the wip addition fails |

## Ran

All test runs with `--project browser --maxWorkers=2` added (no database set-up, two workers).

- `pnpm test apps/client/test packages/runtime/test`, before any change: exit 1; 107 files, 105 passed, 2 failed; 1,790 tests passed, 2 failed (finding 6).
- The two failed files alone, 3 times: exit 0 each; 2 files, 20 tests passed.
- `page-data-chunks`, `page-data-builder`, `page-data-settings` on an empty `node_modules/.vitest-cache`, twice: exit 0 each; 32 tests passed.
- `pnpm test apps/client/test packages/runtime/test`, with the tests patch: exit 0; 107 files, 1,796 tests passed.
- 23 fault runs and 5 re-runs against the new tests (table above): exit 1 where a test is named, exit 0 where NONE. Runs over all of `apps/client/test`: 33 files, 365 tests before the new tests.
- `shell-entries.test.tsx` with the wip patch, 3 times: exit 0; 18 passed. With fault W2 and without the wip patch: exit 0 (not caught).
- The three changed test files, twice at the end: exit 0; 80 passed.
- One probe test (finding 3), run once, then removed.
- `tsc --noEmit` in `apps/client`: exit 0 (its tests are not in that project). `biome check` of the three changed test files: no finding.
- `git show --remerge-diff 1cc33ca42`, `git show 0753bcb72`, `git diff f1fd90d20 520c91500` and `git diff 4af85186c <side>` per file; lists of removed and added lines and of test names compared by script.
- Not run: database commands, `pnpm verify`, the browser suite, lint and typecheck of the other packages.

## Read

- Read in full: `apps/client/src/` `gate.ts`, `page-data.ts`, `router.tsx`, `screens.tsx`, `screens/*.tsx`, `page-chunk.tsx`, `views/shell.tsx`, `views/module.tsx`, `views/settings/index.tsx`, `api.ts`, `device.ts`, `offline.ts`, `offline-view.ts`; `apps/client/test/shell-entries.test.tsx`, `shell-of.ts`; `autobuild/handoff/TUI01/MERGE1.md` and the wip patch.
- Read as diffs against main and against the merge base: `views/billing/billing.tsx`, `views/settings/design.tsx`, `staff-access.tsx`, `members.tsx`, `views/error.tsx`, `picker.tsx`, `support-banner.tsx`, `index.html`; `packages/runtime/src` (`index.ts`, `nav/RuntimeShell.tsx`, `menu.ts`, `texts.ts`, `toNav.ts`, `icons.ts`, `render/PageView.tsx`, `ModalHost.tsx`, `AppRuntime.tsx`); the client tests `navigation`, `page-data-chunks`, `page-data-settings`, `page-data-warm-start`; `packages/i18n/src/init.ts`.
- Read in part: `packages/runtime/src/data/RuntimeDataProvider.tsx` (its client and what clears it), `nav/prefetch.ts`, `device/boot.ts` (`refusesUser`), `pwa/push.ts`, `pwa/sw-navigate.ts`, `views/root.tsx`, the tests `offline-start`, `sign-out`, `page-data-pages`, `vitest.config.ts`.
- Only read, not run: every file of `e2e/` (diffs against main; searched for uses of the old user menu: only "Customize" and "Sign out", both still there); the server's registered shell entries (`packages/server/src/procedures/*.ts`, `shell/answer.ts`) for their keys and addresses.

## Added by the track session after the review

`apps/client/test/page-data-pages.test.tsx` fails on an empty transform cache (`node_modules/.vitest-cache` and `node_modules/.vite` moved away): without the new tests 9 of 76 tests of the three files, with them 11 of 80. Its first test compiles the app inside its own 5 s; the following ones fail in its wake. Warm: 80 of 80, twice. The new tests are not the cause; repaired next, with finding 3.
