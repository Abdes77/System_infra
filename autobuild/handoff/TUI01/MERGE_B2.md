STATUS: DONE

Merge of 5cc3702debb75546cb61204f58321bbc2c4fd887 (pull request 310: main b7b7de539b plus TUI08's cut of the first load) into the code of TUI01 part B (1ddd180765), resolved and staged, not committed.

## The conflicts

- `apps/client/src/router.tsx`: only the header comment and one import. The header names the pages of both sides. Main's late chunks (`track-pages`), its reading of `?offer=` and the search of `/signup` and `/billing` came in without a conflict.
- `apps/client/src/views/login.tsx`, `login-second-factor.tsx`: this track's pages. Main's one change there, `forgetBefore(next)` instead of `forgetSession()`, is now inside `goOnAfterSignIn`.
- `apps/client/src/views/root.tsx`: both. This track's listeners, the window to sign in again and the redrawing; main's `fileMissing` with `onMissing`, and its rule that an ended session leaves `/signup` and `/signup/done` of the platform where they are. `forgetFetched` and `forgetSession` (which now drops the signup's entries too, as main has it) stand in `src/api.ts`, with `signsInThere`; `forgetBefore` stands in `src/after-sign-in.ts`, a late chunk.
- `apps/client/src/views/picker.tsx`: this track's picker. Main's rule for addresses (`goTo`) moved to where the workspace is opened, `openWorkspace`; a refused address is said as before ("could not be opened").
- `apps/client/src/views/signup/signup.tsx`: main's page. What this track had changed in the old one (the answers of `signInWithCode`, the marker of the second factor) went into main's new `account-form.tsx`, which `/signup/done` uses too.
- `apps/client/test/signin-callers.test.tsx`: the tests of both sides, whole.
- `packages/runtime/src/data/cache.ts`: both imports.
- `docs/DECISIONS.md`: main's lines, then ours, then four new ones. Counted line by line: 16746 + 17750 - 16663 = 17833, none lost, none doubled; with the new ones 17837.

## Merged without a conflict and repaired

1. **Refusals of a sign-in on the signup pages.** `account-form.tsx` took every answer but `refused` and `challenge` for a session. It now goes on for `session` alone and tells the others in the words of the sign-in form. Sending a code keeps its one text.
2. **The way to the second factor.** `toChallenge` and `secondFactorHref` mean something else on this side; `signup.tsx`, `done.tsx` and `account-form.tsx` use `secondFactorTo`. Unrepaired, a challenge would have led back to the signup page itself.
3. **`SIGNIN_REQUIRED` of `signup.*`** would also have raised this track's window to sign in again. The interceptor leaves it to the signup pages, as it does the hand-off.
4. **The entries of the signup form** would have been lost over the new password page; it uses `forgetBefore` now.
5. **Where the browser is sent.** Main has one rule and a test that no other file sends it anywhere. This track had six such places: the hand-off, a workspace's own sign-in page (from the hand-off, the picker and the password page), the account page, and Google or Microsoft. All go through `goTo`.
   - **`src/outgoing.ts` of TUI08 changed:** plain `http` is taken for `127.0.0.1` as for `localhost`. The local stand-in for the providers has no other address; without this ten tests of the second-factor suite were red.
6. `showSwitch` comes from `views/show-switch.ts`. Importing it from `views/login` would have failed.

Looked at, nothing to do: signing in and out on the signup pages goes through `signInWithCode` and `signOut`, so the other tabs hear it (a test now says so); `clearRuntimeCache` and `restReads`; main's new pages stand under the guard, and those of them that write for a person use `ownWork`; feature keys, permission lists and the frozen contracts (`pnpm check` is green); `pnpm i18n:test-language` changes nothing, no text of either side is lost. `plan.json` and `state.json` are this track's.

## Changed tests

| file | from | to | reason |
| --- | --- | --- | --- |
| `signup-offer.test.tsx` | fakes of `views/login` and `views/root`; a history without a state | fakes of `views/show-switch` and `src/api`; a history with an empty state | where these things are now. No assertion changed |
| `outgoing.test.tsx` | a fake API module with three members; fake of `views/login` | the real one with those three replaced; fake of `views/show-switch` | the picker uses more of it. One allowed address (`127.0.0.1`) and two refused ones added |
| `signup-accounts.test.tsx` | the calls of the signup and of `/login` are equal | equal but for the time limit, and each call has one | each call has a limit of its own, and two are never equal |
| `billing-kept.test.tsx` | `forgetSession` from `views/root` | from `src/api` | moved |
| `sign-in-again.test.tsx` (ours) | the library of the short messages is part of the page | loaded before the page is drawn | main loads it late. No assertion changed |
| `login-password.test.tsx` (ours) | workspace `globex.example.test` | `globex.ws.localhost` | plain `http` to a host that is not this machine is refused now. The old name is in a new test of that refusal |
| `signin-callers.test.tsx` | the fake session has no address; no sign-out; no refusal for `signup.status` | it has them | for the new tests |

New tests: the signup's refusals on `/signup/done`; the other tabs hear a sign-in and a sign-out there; no window over the signup pages; what `forgetBefore` keeps and drops (six cases); a refused address on the password page. With repair 3, or the keeping of the entries, switched off, tests fail (one and three).

## Commands

- `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate`: done, 13 migration files applied to the local database.
- `node autobuild/steps/tui01-checks.mjs light`: exit 0 (typecheck, lint, check).
- `pnpm test apps/client/test packages/runtime/test/data packages/runtime/test/offline packages/runtime/test/offline-app packages/i18n/test`: exit 0, 141 files, 3631 tests.
- After those two, one line changed in the fake server of `sign-in-again.test.tsx`, because the new test proved nothing without it. Then again: that file, `after-sign-in` and `signin-callers` (114 tests), `pnpm typecheck` and biome on `apps/client`, all green.
- `pnpm test:second-factor`: first run 10 red (repair 5), then exit 0, 76 passed, 4.4 min (limit 420 s).
- `pnpm test:e2e e2e/signin.spec.ts e2e/picker.spec.ts e2e/two-users.spec.ts e2e/signup.spec.ts`: exit 0, 26 passed.
- More than asked, all green: `packages/runtime/test` and `packages/ui/test` whole (3080 tests); `e2e/nonpayment`, `plan-and-settings` and `seats` (5); `e2e/pwa/late-messages` (6).
- `pnpm bundle:report`: first load **339.4 kB** of 350, less than the other side alone (340.00). This track adds the guard's search and kept page (`next-path.ts`), the interceptor and `keepWanted` in `api.ts`, and the listeners of `root.tsx`. That the sign-in page, the picker and the invitation are late chunks here pays for it. That is read from the list of chunks; the parts were not measured one by one. `session-signal`, `after-sign-in` and the window to sign in again are late; so is the library of the messages.
- `tui01-checks.mjs shell-now` was not run (the track session's), nor `pnpm verify`. No server is left running.

## For the reviewer of sign-in, first

1. `src/outgoing.ts`: the one rule of TUI08 that this merge widens (`127.0.0.1`), and its callers in `after-sign-in.ts`, `social-calls.ts`, `login-password.tsx`, `picker.tsx` and `shell.tsx`: what the person sees when an address is refused. In `shell.tsx` nothing happens then.
2. `forgetBefore` (`after-sign-in.ts`) and `signsInThere` (`api.ts`): the signup's entries outlive a sign-in only on the way back to the signup, and `readAsked` gives them to nobody but the user they name.
3. The listener `unauthenticated` in `views/root.tsx`: on the signup pages of the platform it neither leaves nor draws the page anew. Whose form it is, is TUI08's own check there.
4. `account-form.tsx`: every answer of `signInWithCode`.
5. The interceptor in `api.ts`: `signup.*` raises no `signin-again`.

Not proven in a browser: a signup by somebody with an authenticator, there and back. The unit tests with the real router cover it.
