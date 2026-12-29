# TUI01S14b: review

One problem found and repaired: a sign-in made in a tab that does not send the queue was not heard by the tab that does. The rest held against every probe; four tests were added for cases the step's tests did not reach.

Shell: 344.64 -> 344.7 kB
Verify: by TUI01S15

Ran: `pnpm test packages/runtime/test/offline packages/runtime/test/offline-app apps/client/test` (as built: 90 files, 2201 tests, exit 0; on the tree as it is now: 90 files, 2206 tests, exit 0); `pnpm vitest run packages/runtime/test/offline-app/binding-signin.test.ts` and `apps/client/test/offline-start.test.ts` several times with seven probes of my own (one failed on the builder's code and is the repair below, four are kept as tests, two passed and are taken out again); `pnpm vitest run packages/server/test/offline/replay.test.ts` (6 passed); `node autobuild/steps/tui01-checks.mjs light` on the final tree (typecheck, lint, check: exit 0); `pnpm bundle:report` and `node autobuild/steps/tui01-checks.mjs shell TUI01S14b` (344.7 kB, 0.06 over S14's 344.64, budget 0.2, exit 0); `pnpm test:second-factor` on the final tree (58 passed, 5.3 min, exit 0). `pnpm verify` was not run, as the brief and the design's section 7 say. No server is left running.

Files read: the brief; `autobuild/steps/TUI01B-DESIGN.md` sections 1 to 5 and 7; `autobuild/handoff/TUI01/facts-account.md` (who raises `SIGNIN_REQUIRED`); the builder's report; the whole diff; in full `packages/runtime/src/offline/classify.ts`, `types.ts`, `apps/client/src/sign-in-again.ts`, `packages/runtime/test/offline-app/binding-signin.test.ts`; in part `packages/runtime/src/offline-app/binding.ts` (head, session, replay, the writer's side, the messages, `sawRights`), `channel.ts`, `idb-queue.ts` (the stored problem), `wipe.ts`, `offline/queue.ts` (`settle`, `retry`, `sendable`, `mergeable`), `offline/replay.ts`, `device/boot.ts` (`refusesUser`), `data/cache.ts` (`followRefusals`), `data/live/rest.ts`, `apps/client/src/api.ts` (interceptors, `queueApi`, `meQuery`), `offline.ts` (`bind`, `followMe`, `leave`, `openAgain`), `device.ts` (`followRefusals`, `releaseBoot`), `session-signal.ts` (the listener of `signin-again`), `views/sign-in-again.tsx` (what it reads after a sign-in), `apps/client/test/offline-start.test.ts`, `packages/runtime/test/offline-app/binding.test.ts` and `tabs-fakes.ts` (two tabs), `packages/server/src/middleware/session.ts`, `auth/signin-session.ts`, `auth/signin-hooks.ts` (the sign-in time at enrolment), `procedures/me.ts`, `packages/api-contract/src/errors.ts` and `contract/me.ts`, `docs/ARCHITECTURE.md` (the offline queue, the table of refusals), `autobuild/steps/tui01-checks.mjs` (`report`, `shell`).

## Problem found

**A sign-in in another tab did not reach the queue (medium).** One tab sends the queue for all tabs of the profile, and only that tab knew that it waits for a sign-in. It asked `me.get` again only when its own page read `me`. A person who signed in again in another tab (that tab's page reads `me`, the sender's does not: a tab whose person is the same asks nothing) left the changes waiting until the sender's tab was looked at again or something else was saved. Changes made in the tab in front go through the same sender, so they waited too.

Repair, in `packages/runtime/src/offline-app/binding.ts`: every tab reads the queue, so a tab that does not send sees the change that waits with the problem `SIGNIN_REQUIRED`. When its page reads `me` then, it tells the sender with the message `kick`, which exists, and the sender asks `me.get` itself and decides as before (same person, newer sign-in). Nothing is told when nothing waits. The comment of `kick` in `channel.ts` says so; one line in `docs/DECISIONS.md`.
Test: `binding-signin.test.ts`, "a sign-in heard in a tab that does not send: the sender is told, and all are sent once". It fails without the repair ("never: the queue was sent").

## Tests added for what was not proven

- `apps/client/test/offline-start.test.ts`, "a queued change refused for an old sign-in asks once, wipes nothing and is sent after the sign-in": the real app with the real binding. Nothing tested the two lines of `offline.ts` that carry the step into the app (`api: queueApi()`, `onSignin`). The test fails when the queue uses the page's API client (two events, one without `queue`). It also proves "the device copy untouched" where it counts: the copy, the working sets, the wrap and the binding are as they were.
- Same file, "a session without its second factor: asked once by the queue, the changes kept and sent after": the server's real shape, every call refused, the page's own `me.get` too.
- `binding-signin.test.ts`, "the session loses its second factor in the middle of a run": the question before the second send is the first to be refused (`confirmSession`), a path no test reached.
- `binding-signin.test.ts`, "a refusal that comes while the tab rests asks nobody; the change is sent after the rest": point 5 of the brief for an answer that was under way when the rest began.

## Also changed

- `packages/runtime/src/offline/queue.ts`: the comment of `retry` named `refused` and `old` items only; it now names the item that waits for a sign-in too. No behaviour.
- `docs/DECISIONS.md`: two lines at the end (the repair; the second point below).

## Checked and left as it is

- **Second factor and "nothing is wiped".** For a session without its second factor the server refuses the page's own `me.get` as well. For that refusal the rule of part 21 stands (`refusesUser`; `docs/ARCHITECTURE.md`, table of refusals): the copy, the working sets and the wrap go; the queue and the grant stay. The second new app test shows the outcome: the changes are kept in order and each is sent once when the session is whole. So point 2 of the brief holds for the queue's own calls and for `fresh`, not for the page's own refusal with `second-factor`. The brief's "as today" is not what the code did before the step either. Changing that rule belongs to part 21 and its security review, not to this step; recorded in `docs/DECISIONS.md`.
- **The window opens in the sender's tab only**, which may be hidden (the builder's deviation). With the repair a sign-in made in any tab is heard. A window in the tab in front would need a new message between the tabs and a rule for "once"; not built. Today the server refuses `records.*` only for a missing second factor, and then every tab's own calls lead to the set-up by themselves.
- `policy` as a reason is treated as `fresh`. The server gives it for the hand-off only, never to a call of the queue.
- After a missing second factor the queue goes on as soon as `me.get` answers. Checked in `signin-hooks.ts`: enrolment keeps the sign-in's time, so "newer" cannot be asked there.
- No loop: no timer asks while the queue waits; each reading of `me` by a page leads to at most one `me.get` of the queue; a second refusal after a newer sign-in holds again and asks once (S14's window stays shut for ten minutes).
- Another person, a support session, a restart, a take-over by another tab, "send again" from a tab that does not send, the session ending while the queue waits: probed, all as the brief says.
- A later change of the same record merges into the waiting one (it was never applied: the refusal comes before the write). The stored item with its problem passes the storage's check and a restart.
- `FORBIDDEN` and the other refusals are classified as before; `UNAUTHENTICATED` wipes as before.
- Nothing copied: no row for `THIRD_PARTY.md`. No frozen contract file and no path of the "do not change" list was changed, by the builder or by me.
