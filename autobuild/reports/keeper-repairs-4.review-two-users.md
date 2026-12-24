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

## Second round
By the same reviewer, on d3832ceb8, 24 December 2026. Verdict: approve. F2, F3 and F5 are repaired and held by tests; two of the five F2 guards have no test (below). F1 stays open by order.

The four directories (runtime data, offline-app, app, staff console): 962 tests, all green.

| Fault, each alone | Red tests |
| --- | --- |
| `members.tsx`: the plain client for `ownCache` | 1: members-roles "a change that fails after somebody else signed in puts no listing of the first back" |
| `design.tsx` (app): the plain client | none |
| `device.tsx`: the plain client | none |
| staff design page: `isMine` ignored | none |
| staff plan page: `isMine` ignored | 1: staff-change "puts the answer to a save of the first into no cache of the second" |
| `binding.ts`: `ownerOf` not asked | 1: binding "puts no row into a client that is the next user's and reads its me anew" |
| `sendOnce` without `maySend` | 1: owner "sends no change of a comment in the name of the second" |
| mutation cache not cleared, runtime (`empty`) | 1: another-user "keeps no save of the one before" (the app's client; the same function) |
| mutation cache not cleared, staff console | 1: staff-change "a save under way knows that it is of the session before" |
| no `owner` in `page-data.ts` | 1: another-user "empties the client a page was read into before its own me came" |

What is left
- The guards in the app's design settings, the device settings and the staff design page are right by reading but no test holds them. Low: each is one line of the pattern that members and plans prove.
- `device.tsx`: the late answer of the first no longer enters the cache, but `stopDeviceCopy` or `resumeDeviceCopy` still run on it. Low: the mode is the workspace's, not the person's.
- F1 (K4-F8) and the staff console that never learns without a navigation (K4-F9): open, recorded truthfully. "It was so before this batch" holds for two people of different roles; for the same role the mixed screen is new, because before nothing changed at all.
- `docs/DECISIONS.md` K4R2 (the two new clauses) is true. The only cache writes outside `ownCache` and `sameSession` are the platform design pack of the staff console (needs no session) and the seeds of `me`, configuration and branding from a server answer.

`ownerOf` in `namesSomebodyElse`: a client no `followOwner` watches answers null and the old reading of `me` decides, as before. A legitimate offline start gets the client made with `owner: me`, the queue's own user, so nothing is held back. The owner is never behind the `me` in the cache.

Other late writers of the same kind: none found in `apps/client`, `apps/admin` or `packages/builder` (every `setQueryData` and `setQueriesData` listed and read; the rest only read again under the present session).

Proved by running: the table; probes P1, P3 and P4 again (P1 still passes: F1 is open; P4: 4 `me.get` at once, 6 in the next 100 s, both clients on the second user). P2 and P5 copy the unguarded pattern with a plain client, so they still pass and prove nothing about the repair; the members and binding faults do.
Only read: the three untested guards, the device side effect, DECISIONS and FINDINGS, the legitimate offline start, the search for other late writers. The browser spec was not run. Worktree clean, nothing committed.
