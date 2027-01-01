# TUI01 part B, ninth merge (chain F's bundle 23): independent review

Reviewed: HEAD `94c400f20a` of `tui01-b8` (parents `8dd65a9e44`, `523eda7cf8`), by a reviewer that did not see the work. Read: the combined diff of the code, and whole: `apps/client/src/api.ts`, `session-signal.ts`, `sign-in-again.ts`, `after-sign-in.ts`, `next-path.ts`, `views/root.tsx`, `views/login.tsx`, `views/sign-in-again.tsx`, `views/signup/{signup,signed-in-as,who}`, `views/account/index.tsx`, `views/own-name.tsx`, `packages/ui/src/sign-out.tsx`, `apps/admin/src/{api.ts,staff-session.ts,views/root.tsx,views/passkeys.tsx}`, `packages/runtime/src/data/{own.ts,live/rest.ts,live/leaving.ts}`; in parts: `router.tsx` (both apps), `views/shell.tsx`, `views/picker.tsx`, `views/signup/done.tsx`, `offline.ts`, `device.ts`, `page-data.ts`, `RuntimeDataProvider.tsx`, `packages/server/src/auth/{sign-out.ts,instance.ts}`.

## Verdict

The join holds both rules once the repairs below are in. Nothing of either side is lost in the files read, no right is widened, no test is weakened. Two tests of the track were left stating the behaviour before the join and failed (F1); they are rewritten to the joined behaviour and say more than before. One weakness of the cover itself, which main has too, stays open (F7).

What holds, checked by reading:

- `announce(null)` is sent only in the tick of the server's yes, once for each sign-out, also after several tries; no try without a yes sends anything. `personLeft` runs before every forgetting, so a `me` under way names nobody (`keepWanted`).
- Under the cover the API client asks nothing (interceptor), the page and the window to sign in again are unmounted (both are inside `SignOutGuard`), the runtime's client and its drafts go with the shell, the cache, the signup form, the device's copies and the changes waiting offline are dropped at the first answer that is no yes and once more at the yes.
- `unauthenticated`, `other-person`, `drawAnew` and `router.invalidate` draw nothing over the cover: all of them draw inside the guard.
- `leftAtLast` runs before the caller's own navigation (the guard's effect is flushed in the tick of the yes, the caller goes on a tick later); both lead to `/login` without a kept page; `/login` (only the "somebody else" of the platform's page signs out there) keeps the address of the person who is at the screen; the signup pages stay and start anew, with nothing of the form.
- `signup.tsx`: another tab's sign-out is asked of the server and, when nobody is signed in, empties the form as the button does, also when this tab's session had only ended before; a session that only ended keeps chain E's rule.
- From the bundle: `own-name` works through `ownWork` and is keyed with the runtime by its person; `loadBlocks` reads nothing of a person; the assistant's runner (TAS1) asks through `askFor` and has no screen yet; the chat's two reads still wait between the two factors (`whenAwake` sees the same error codes as before); no new query client, sign-out, timer or way to `/login` of its own was found in the client, the runtime or the blocks.

## Findings

| # | Severity | Where | What |
| --- | --- | --- | --- |
| F1 | high (two tests that cannot pass) | `apps/client/test/session-signal.test.ts:449`, `apps/client/test/after-sign-in.test.tsx:438` (both before) | "a sign-out only once the server answered" still expected `signOut` to reject when the server does not answer; joined, it never rejects but waits for the yes, and the test ran into its time limit. "a sign-out without an answer keeps the question, and says so" still expected the sentence of the sign-in page; joined, the cover says it, and the sign-out left waiting made the next test fail too. Both failed on the merge as it was (run by the reviewer). |
| F2 | medium (missing test) | `apps/client/src/api.ts:659` | Nothing tested the track's half of the joined `signOut`: that no try without a yes tells the tabs, and that the late yes tells them once. |
| F3 | medium | `packages/ui/src/sign-out.tsx:88`, `apps/client/src/session-signal.ts:59` | A tab whose sign-out waits for the server did not follow another tab's sign-out: it went on saying "still signed in" for up to 30 s after the session had ended, and only then asked. See F7 for why the wait matters. |
| F4 | low | `apps/client/src/api.ts:648` | A second press before the first answer ran a second sign-out of its own: the tabs were told twice, and when the first answer was a refusal and the second a yes, the caller went on under a cover that still said "signed in". |
| F5 | low | `apps/client/src/session-signal.ts:124` | `ownerQuery` asks the server directly, past the interceptor. Under the cover a route guard (browser "Back") read and kept who is signed in on the platform address, and told the other tabs. Nothing was drawn; it went with the yes. |
| F6 | low | `apps/admin/src/views/root.tsx:41` | The staff console's `onLeft` always led to `/login` without a search. "Sign in again" of the passkeys page leads to `/login?next=passkeys` after the same yes; the result was right only because the guard's effect runs first. |
| F7 | medium, open (main has it too) | `packages/ui/src/sign-out.tsx:85` | The cover asks again without knowing whose session the browser holds by then. Details are in the answer to the track session, not here. F3's repair closes the common course; the rest needs the cover to know which session it is ending. |
| F8 | info | `apps/client/src/views/root.tsx:222` | `Toaster` and `RefreshPrompt` stand outside the guard: a toast raised a moment before the cover stays readable over it for its few seconds. Not from the join. |
| F9 | info | `apps/client/src/sign-in-again.ts:63` | A refusal `SIGNIN_REQUIRED` that answers a request sent before the cover opens the window's state under it. It is not drawn there, and the window closes itself on `/login`. No repair. |

## Repairs (in the worktree, not committed)

- F1, F2: `apps/client/test/session-signal.test.ts`: the stale half of the test is replaced by "a sign-out the server did not confirm: nothing on a try without its yes, then once" (no answer, 503, 429, then yes: four questions, one message, the cover stands until then). `apps/client/test/after-sign-in.test.tsx`: "a sign-out without an answer says that they may still be signed in; the yes leads to the form of this address": through the real router and Root, the cover stands with the session still there and nobody is taken in; after the yes `/login?workspace=…&next=…` keeps its address, shows the form, names nobody, and the sign-in of the next person leads on as the address says (this is also the test of `leftAtLast` on `/login`).
- F3: `askSignOutNow` in `packages/ui/src/sign-out.tsx`; `session-signal.ts` calls it when another tab tells of a sign-out. Nothing is believed: the tab asks the server, whose answer decides. Tests: `packages/ui/test/sign-out.test.tsx` ("asks at once when it is told to…"), `session-signal.test.ts` ("a sign-out that waits for the server asks at once when another tab tells of one"; a sign-in told meanwhile asks nothing).
- F4: `signOut` of `apps/client/src/api.ts` joins a sign-out under way (`leavingNow`). Test: "a second press joins the first…".
- F5: `ownerQuery` refuses under the cover, as the interceptor does. Test: "under the cover of such a sign-out it is not read who is signed in".
- F6: the staff console's `onLeft` keeps the address of `/login`. Test: `apps/admin/test/sign-out.test.tsx`, "keeps the address of the sign-in page…".

No limit, check or existing assertion was loosened. Two assertions are gone, both of what chain E's rule replaced (F1): "`signOut` rejects without an answer", and "the sign-in page says that the sign-out failed". What they protected is asserted more strictly by the tests in their place: nothing is told to the tabs on three tries without a yes; no form and no way into the workspace while the session may be there.

## Not checked

- No browser suite, no typecheck, lint or `pnpm check` by the reviewer (the track session runs them).
- The server side of the bundle was read only where it touches the sign-out (`endOwnSession` first in `hooks.before` of both instances, `SIGN_OUT_UNCOUNTED`); the changes to `packages/permissions` (`org.ts`, moved members) and to the invitation's `inviterCovers` were not reviewed.
- `packages/runtime/src/data/cache.ts` and `live/*` other than `rest.ts` and `leaving.ts`, `views/signup/done.tsx`, `offline.ts` and `device.ts` were read in parts only; the merge changed none of their sign-in logic.
- The order of the guard's effect and the caller's navigation (second bullet of "what holds") is argued from the code of React and the router, not measured in a browser.
- Documents, catalogs other than `en.json` and `docs/acceptance/suites.json` were not compared line by line.

Ran: (single files with `pnpm vitest run <file>`, after the repairs, all passed) `apps/client/test/`: `session-signal` (45), `after-sign-in` (45), `sign-out`, `device-wipe`, `signin-callers`, `signup-accounts`, `signup-off`, `signup-offer`, `signup-offer-link`, `sign-in-again`, `sign-in-form`, `sign-in-rules`, `signin-chunks`, `shared-sign-in`, `shell-other-user`, `account`, `account-sign-ins`, `login-second-factor`, `login-password`, `oauth-accounts`, `own-name`, `another-user`, `billing-kept`, `billing-page`, `next-path`, `outgoing`, `personal-settings`, `voice-settings-harden`, `app-entry`; `packages/ui/test/sign-out`; `apps/admin/test/`: `sign-out` (5), `passkeys`, `design-switch`, `shell-navigation`, `staff-change`. Before the repairs: `session-signal` of HEAD (1 failed, time limit), `after-sign-in` of HEAD (2 failed), and the new staff test against the unrepaired `root.tsx` (failed, as it must). `biome check` of the eight changed files: clean. `tsc --noEmit` of `apps/client`, `apps/admin` and `packages/ui`: clean.
