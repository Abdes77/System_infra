STATUS: DONE

Shell: 344.65 -> 344.7 kB
Verify: by TUI01S15
NOT FROM BLOCKS: no screen of its own: the window is S14's, the queue is not a screen.

A change refused with `SIGNIN_REQUIRED` now stays `pending` in its place with its write id. The person is asked once, nothing on the device is wiped, and the changes are sent after a new sign-in. Attempt 2 kept the code of attempt 1, checked it and ran the checks.

## What was built

- `classify`: `SIGNIN_REQUIRED` gives `auth`, with a problem that names the reason. `UNAUTHENTICATED` is unchanged, and `FORBIDDEN` and the other refusals are unchanged.
- `binding.ts`: holds the sending, calls `onSignin` once until the sending goes on again, and goes on when `me` names the queue's own person with a newer sign-in. No timer tries the refused sign-in again.
- `queue.ts`: "send again" (`retry`) also accepts a change that waits for a sign-in.
- Client: the queue calls the API through `queueApi()`, which raises no window itself. `onSignin` raises `signin-again` (window for `fresh`, set-up for `second-factor`), without the "Save again" notice.
- One new catalog text, `offlineQueue:reasons.signIn`, in `en.json` and `ar-XB.json`.

## Done when

1. `pnpm test packages/runtime/test/offline packages/runtime/test/offline-app apps/client/test`
   - `Test Files 90 passed (90)`, `Tests 2201 passed (2201)`, exit 0.
   - `packages/runtime/test/offline-app/binding-signin.test.ts`, three waiting changes, the first refused:
     - `fresh` and `second-factor`: asked once, order kept, nothing wiped (`onAuth` and `onRefused` not called, the stored queue intact), each sent once after the sign-in.
     - Also: the window closed, another person signed in, a second refusal after a fresh sign-in, a restart in between, a start on a session without its second factor, a resting tab.
   - `apps/client/test/sign-in-again.test.tsx`, "the offline queue on the way to the window": the refused call opens nothing by itself, the queue's event opens the window or leads to the set-up, and no "Save again" notice follows.
   - `classify.test.ts` and `replay.test.ts` cover the new outcome and "send again".
2. `pnpm test:second-factor`: `58 passed (5.4m)`, exit 0. No spec under `e2e/` was changed.
3. `node autobuild/steps/tui01-checks.mjs light`: exit 0 (`pnpm typecheck`, `pnpm lint`, `pnpm check` each exit 0).
4. `pnpm bundle:report`: first load 344.7 kB, 0.05 kB more than S14's 344.65 (budget 0.2, limit 350). The `shell` check itself reads this report, so it was not run before the report was written.

`pnpm verify` was not run, as the brief says.

Existing code: nothing was searched or copied; this is platform-specific.

## Deviations

- After a `second-factor` refusal the queue goes on as soon as `me.get` answers again, not on a newer sign-in: the server keeps the sign-in's time when the second factor is set up (docs/DECISIONS.md).
- "The queue's usual place" is the waiting item itself (`problem` with `offlineQueue:reasons.signIn`). No screen in the app lists queued changes or their problems yet, so a person who closes the window does not see this text on a page today. That screen belongs to part 21.
- The window opens in the tab that sends the queue, which need not be the tab in front.
- After a restart the waiting change is tried once with the current sign-in and the person is asked once: the refused sign-in's time is not stored.
- After a sign-in in the window, S14 does not open it again for 10 minutes. A second refusal within that time holds the changes without a window.

## For the orchestrator: build files in the working tree

`autobuild/plan.json`, `autobuild/steps/TUI01B-DESIGN.md`, `autobuild/steps/TUI01S14c.md` (shown as deleted) and `autobuild/steps/tui01-checks.mjs` differ from `HEAD`. This attempt did not edit them.

- They now match this step's base, `8d93ac845c`.
- `HEAD` is one commit later, `0e86380675` ("a step that runs the sign-in suite's files side by side"), which added TUI01S14c. It was committed at 21:42:34, after the step was first issued at 21:42:01.
- So the gate apparently read that commit as the builder's edit and restored over it. That explains the failure of attempt 1.
- Committing the working tree as it stands would remove TUI01S14c from the plan. Re-apply `0e86380675` to those four files (they were left alone here, because any edit under `autobuild/` fails the step).

Skipped: none.
