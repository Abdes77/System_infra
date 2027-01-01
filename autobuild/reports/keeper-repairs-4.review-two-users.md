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

## Third round, the shell
By the same reviewer, on f028c3cf5, 24 December 2026. Verdict: approve with changes. K4-F8 is closed: whichever client learns first, the shell and the runtime change in one tick, also for two people of the same role and for a preview that learns first. One sentence of `docs/DECISIONS.md` K4R8 is false and must be corrected, and three lines have no test.

What is false: "`me.get` answers the same with and without the preview header". With a preview as roles (`x-config-preview-roles`) it answers other `roles` and another `permissionsVersion` (run: the admin viewed as the viewer got the viewer role and 779275996 for 1258984573). With the plain preview header the answers were equal. Cause: `buildMe` reads `config.roles` and `config.heldRoleIds`, and in a preview `config` is the preview's (`accessFor` in `packages/server/src/context.ts`, `loadAccess`). Consequence, by reading: when a role preview is the client that learns, the shell holds the second person's `me` with the viewed roles for one round trip, until its own re-read; the user id, grants and features are right, the configuration is read once more. Nothing of the first person is shown. Low. Repair either side: the listener gives only what tells people apart and lets the re-read bring the rest, or `me.get` answers roles and version from the published side.

| Fault, each alone, restored | Red |
| --- | --- |
| the `onOtherUser` listener does nothing | 2: shell-other-user "names nobody of before when the task ends, then the second with their own menu", "drops the answer to a me the shell had asked before" |
| `me` given one microtask late | the same 2 |
| `me` given one timer late | the same 2 |
| `useOwnerOf` removed from the shell | 1: shell-other-user "names nobody of before … their own menu" |
| the app client's `config` not reset | 2: that test, and another-user "loses what was read for the one before in the same tick" |
| the re-read of `me` removed | 1: shell-other-user "drops the answer to a me the shell had asked before" |
| the key on `AppRuntime` removed | NONE, in the unit tests and in the browser spec (9 of 9 pass) |
| the key on `LockedLayout` removed | NONE, in the unit tests and in the browser spec (9 of 9 pass) |
| the guard `held.user.id === now.user.id` removed | NONE; nothing loops: one more `me.get` per change (3 for 2 when the runtime learns, 2 for 1 when the shell does) |

The claims
- No loop between clients: run for one change both ways, with and without the guard. Crossing answers, by reading: the listener's re-read cancels the shell's `me` under way, `leaveTo` removes a runtime's; every client asks the same session.
- `if (!held)`: right. Without a `me` in the app's client (sign-in page, after a sign-out) no shell and no runtime is drawn, and the router reads `me` itself. Read only.
- The device copy: `follow` in `apps/client/src/device.ts` hears a `me` set by hand as it hears a fetched one, and another user lets the boot go exactly as on the shell's own poll; `boot.follow` only gets a `me` of the same user, so the viewed roles never reach it. Offline use (`followMe`) leaves on any `me` of another profile, and `waiting` holds the next runtime back as before. Read only.
- A locked workspace has no runtime, so only the shell learns; it draws in the tick and the key empties the page's own state. Read only, and no test.
- The witness: keeping the last noted state adds a state to every look. Every "none of these" assertion sees the same or more. The two "at least one" assertions (`neverPainted`, `tabIsSales2s`) can now be met by the state the tab already was in, which is what they mean to say; none needs a new change. Not weaker. The waits of 31 s were replaced by a stricter check (the shell knows as soon as the runtime does).

What is left
- Correct the sentence of K4R8 (and decide on the repair above).
- No test for the key on `AppRuntime` (now only keeps the loaders' client and the drawn one the same), the key on `LockedLayout`, and the whole locked case.

Proved by running: `apps/client/test` and `packages/runtime/test`, 1810 tests green; `e2e/two-users.spec.ts` 9 of 9, three times (clean, and with each of the two key faults); the nine faults; the count of `me.get`; the two answers of `me.get` in `packages/server/test/permissions/preview-roles.test.ts` (a temporary probe, removed).
Only read: the consequence of the viewed roles in the shell, crossing answers, `if (!held)`, the device copy and offline use, the locked workspace, the witness. Worktree clean, servers stopped, nothing committed.

## Fourth round
By the same reviewer, on 04db6546a, 24 December 2026, unit tests only. Verdict: approve.

1. The role finding is closed. The shell takes no runtime's answer: `onOtherUser((now) => leaveTo(queryClient, now))` uses `now` only to tell who, and the shell reads `me.get` itself, without preview headers. The new test "a preview as other roles learns first gives the shell none of its me" goes red without the listener and without the reset.
2. Nothing relies on `leaveTo` removing `me` (read): a runtime on screen is drawn anew by its tenure and finds the reset query being read; `namesSomebodyElse`, `isOthers` and `serveOffline` ask the owner, not `me`; the router's `read(meQuery())` joins the read under way. The followers in `apps/client/src/device.ts` and `offline.ts` hear only a `me` that names somebody, so the first person's boot and binding now end when the second person's `me` arrives, one round trip later than in the third round's form (longer without a connection). Nothing is written or sent for anybody in that time: the shell draws nothing, the device rules have no `me`, and the binding's rows go nowhere (`ownerOf`).
3. The re-read fails: the owner is the second person, `me` is absent, the shell draws nothing, and the next poll heals it (run, with two runtimes). `UNAUTHENTICATED` goes to the sign-in page as any other (read). The first person signs in again at that moment: one client learns the second, the other reads the first, and both settle on the first, owner and `me` agreeing, after 4 calls of `me.get` (run). Owner and `me` cannot disagree for good: `leaveTo` never leaves a `me` of the user before in the client.
4. `docs/DECISIONS.md` K4R8 and K4R2 as they stand: true, with one small thing: "RESETS an observed `me` instead of removing it" is not held by a test, since removing it as before passes all 607 tests too.

| Fault, each alone, restored | Red |
| --- | --- |
| `leaveTo` empties with `forgetAll`, not the client's own way | NONE (the shell's branding kept on `leaveTo` has no test) |
| the reset of an observed `me` removed | 4: shell-other-user "names nobody of before…", "drops the answer to a me the shell had asked before", "a preview as other roles learns first…"; owner "goes in the tick in which another client of the page learns it…" |
| `me` removed as before, not reset | NONE |
| the shell's listener does nothing | 3: the three shell-other-user tests above |

Left, all low: a test for the branding kept on `leaveTo`; the two keys' tests as said in the third round (the locked one now has a test, which I did not fault).
Proved by running: `apps/client/test` and `packages/runtime/test`, 1812 green; the four faults; the two probes of point 3 (temporary, removed). Only read: points 2 and 4, `UNAUTHENTICATED`. No browser, server or database used; worktree clean; nothing committed.
