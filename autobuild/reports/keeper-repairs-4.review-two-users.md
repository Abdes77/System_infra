# Independent review of two users in one browser (item 2)

By an agent on the stronger model that did not see the work, in a worktree of its own, on b1a14b64a, 24 December 2026.

## First round: approve with changes
| Finding | Answer |
| --- | --- |
| F1, medium-high: the shell's client is neither emptied nor told when a runtime learns first (`onOtherUser` has no listener in the app) | Left to TUI01's shell part, as the order says; FINDINGS K4-F8 |
| F2, medium: a save under way still runs its callbacks: a rollback in the members page put the first person's listing back; the same pattern in the design and device settings and in two pages of the staff console. Emptying the mutation cache was held by no test | Repaired (`ownCache`, `sameSession`), with tests |
| F3, low to medium: while `me` is being read anew, the offline binding took a client for its own user's | Repaired (`ownerOf`), with a test |
| F4, low: no test for the `owner` option in `page-data.ts`, the guard in `rereadType`, the clearing of `freshUntil` and `emptied` | The first has a test. The other two only decide how fresh a read of the second person is, never whose rows it holds; no test |
| F5, low: a change or removal of a comment that crosses the tick was sent under the second person | Repaired, with a test |
| F6, note: the staff console learns only on a navigation | FINDINGS K4-F9 |
| F7, note: one assertion of the browser spec replaced | docs/DECISIONS.md, K4R2 |

No loop between the clients was found (at most 4 readings of `me` for a late old answer).

## Planted faults, each alone, and how many tests turned red
Owner compared by tenant only 17; emptying one microtask late 5; one timer late 6; default `networkMode` in the runtime, the app and the staff console 1 each; `ownCache.mine()` always true 6; `key={tenure}` removed 2; `leaveTo` not called 2; `leaveTo` keeping `me` 1; the staff console's emptying removed 1; an offline runtime still served 1; the app's `forget` doing nothing 1, keeping queries on screen 1; `maySend` ignored 2; no `onOtherUser` 3; retry while offline 1; the staff `Outlet` without its key 2; a staff sign-out that keeps the id 1. **None** for: the mutation cache not cleared (runtime, staff), no `owner` in `page-data.ts`, `rereadType` unguarded, `freshUntil` and `emptied` kept (see F2 and F4).

## Only read
F3's path, F5, F6, the browser spec, the late writers of the feed, money, CSV and chat (they only read again), `packages/builder`.
