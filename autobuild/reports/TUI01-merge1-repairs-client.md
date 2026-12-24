# TUI01, merge 1: repairs of the client half (findings 3 and 6, and the cold test runs)

24 December 2026, on top of 311d568d6, not committed. Changed: `apps/client/src/views/shell.tsx` and tests of `apps/client`. `packages/runtime` is unchanged: `RuntimeShell` sends a click where it should, the fault was in what the client did with it.

## 1. "Page not found" after a click on "Settings" in the side menu (finding 3)

**Cause.** A navigation of the runtime sets `ahead`: the address the runtime may draw at once, before the router has finished the route, because its page is loaded already. `TenantShell` set it for every address. `/settings` and `/module/<key>` are drawn by a route of their own, so the runtime, still on screen through the route of `/p/<id>`, was told to draw an address it has no page for.

**Change** (`apps/client/src/views/shell.tsx`).
- `ahead` is set only for an address the runtime draws itself (`drawnByRuntime`): a `/p/<id>` that is not the page of a locked module. For any other address the open page stays until the route is ready.
- Same fault, found on the way: an action that opens a locked module's page emptied the content area until the chunk of the module page was there. Repaired by the same condition.
- Same fault, second case: a click on "Settings" while the page just opened from the menu still waits for its route (the `me` is asked again) went back to the page before it. `shownHref` now keeps the page that is on screen.

**Tests** (`page-data-pages.test.tsx`, a new group of five; every state of the screen is recorded):

| Test | Before the repair |
| --- | --- |
| "Settings" of the side menu, its chunk held | failed |
| a locked module of the side menu: the open page, then the module page with "Not in your plan" | failed |
| an action that opens a locked module's page | failed |
| "Settings" right after a page whose route still loads | failed |
| no route, a path under a page, no such page, a closed screen: "Page not found" | passed, and passes (guards what must stay) |

Planted faults: without the lock condition the third test fails; without the change in `shownHref` the fourth fails.

Unchanged: a route with a loading text of its own (`/settings` has one) shows it after the router's delay of 1 s, as for every settings page (QNAV2.1). `/p/` pages have none.

## 2. Tests that fail when nothing is cached (finding 6)

**Cause.** The first test of a file compiled the whole app inside its own 5 s. Cold, on this machine with nothing else running, the first test of `page-data-pages` takes 4.2 to 4.5 s, so it passes or fails by what else the machine does; the tests after it fail in its wake.

**Change.** `apps/client/test/compile-app.ts`: `compileAppFirst(...chunks)` compiles the app and the chunks a file loads late in `beforeAll` hooks, as main's repair in `page-data-settings` does. Each part has a hook of its own: in one hook the parts together ran past the 10 s of a hook on half a core. No limit was raised; the total time allowed for compiling is larger, because there are more hooks.

| File | Cold, before |
| --- | --- |
| `page-data-pages` | 11 of 12 failed |
| `page-data-builder` | 1 of 11 failed (time-out of the first test) |
| `navigation` | 4 of 5 failed |
| `shell-entries` | 17 of 18 failed |
| `shell-feed` | 2 of 3 failed |
| `design-switch` | 10 of 13 failed |
| `page-data-settings` | passed (main's hook); now uses the helper |
| `page-data-chunks` | passed (has its own hook, kept with its 30 s) |

`navigation`, `shell-entries`, `shell-feed` and `design-switch` were not in the finding; they were found by running every file that imports the app inside a test. `shell.tsx` was being edited during the run of `navigation` and `shell-entries`; the time-out of their first test does not depend on it.

`page-data-chunks` near line 500 has a different cause: the connections screen's own file is a chunk that comes before the held module, and the test asserted at once. Shown by delaying that file by 80 ms: the reviewer's failure ("connections: expected undefined to be 1") in the run before, not in the run after. The test now waits for exactly one request (as main does in `page-data-settings`); two later tests of the file still assert exactly one at the end. The hook also compiles that file.

Looked at and left: `page-data-warm-start`, `device`, `device-settings`, `device-wipe`, `device-preload`, `offline-start`, `sign-out`, `main-host-kind`. All pass cold; they import most of the app at the top of the file, where no limit applies (first test 0.3 to 1.6 s in the five measured).

### Before and after, nothing cached

Each file alone on an empty transform cache of its own (`--fsModuleCachePath=<empty directory>`), so that the other session's runs were not disturbed.

| Run | Before | After |
| --- | --- | --- |
| `page-data-pages`, first run of the day | exit 1, 11 of 12 failed | not run then |
| `page-data-pages`, quiet machine | exit 0, 5 of 5 runs; first test 4.2 to 4.5 s | exit 0, 6 of 6 runs; first test 0.5 to 0.6 s |
| `page-data-pages`, half a core | exit 1, 2 of 2 runs (11 and 12 of 12 failed) | exit 0, 3 of 3 runs |
| the other files of the table, half a core | not run | exit 0, one run each (`page-data-chunks` not run) |
| all eight files, final code | see the table above | exit 0 each; 88 tests passed |

The six quiet runs after the repair were made with the helper as one hook; the final code was run once more (last row).

With `node_modules/.vitest-cache` and `node_modules/.vite` really moved aside:
- seven files together, `--maxWorkers=2`: before exit 1 (1 of 71 failed), after exit 0 (76 passed);
- `page-data-pages` alone: before **exit 0** (12 passed: the machine was quiet, see the cause), after exit 0 (17 passed; again with the final code).

The caches were put back.

## Commands at the end

| Command | Result |
| --- | --- |
| `pnpm test apps/client/test packages/runtime/test/nav --maxWorkers=2` | exit 0; 38 files, 426 tests passed |
| `pnpm --filter ./apps/client typecheck` | exit 0 |
| `pnpm --filter ./packages/runtime typecheck` | exit 0 |
| `node tools/verify.mjs --only lint` | exit 0 |
| `node tools/verify.mjs --only check` | exit 0 |

## Not verified

- No browser suite and no real browser: the click was tested with happy-dom and held chunks only.
- `page-data-builder` near line 358 (finding 6) was not seen to fail there; cold it failed by the time-out of its first test, which is repaired. A slow machine with a warm cache was tried once on one core beside one busy loop and passed.
- Much slower machines: on half a core the hooks pass; the limit of 10 s for one hook stays.
- The size of the shell's first load was not measured; the change adds a few lines and no import of a new file.
- `pnpm verify` as a whole was not run. The typecheck of `apps/client` does not cover its tests.
- Independent review of the change is still open.
