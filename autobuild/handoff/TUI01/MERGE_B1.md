STATUS: DONE

Merge of main 18e051dd6d2028f22811082daa3ab0c232dfcca6 into claude/final-build-tui01-f-a (1d39de7224), resolved and staged, not committed.

## The conflicts

One way back is left: this track's. The history entry of the sign-in page keeps the wanted page (`keepWanted`, `signinNext`); the address does not name it.

- `apps/client/src/next-path.ts`: ours. From main only `sharedNext` stays, as the rule of what a shared address is (`views/shared-screen.tsx` uses it too). Main's `loginHref(next)`, `secondFactorHref(next)`, `nextSearch` and `toChallenge(history, next)` are gone; ours of the same names stand in `after-sign-in.ts` and here.
- `apps/client/src/router.tsx`: our guard, with `keepWanted(location)`. The header names the pages of both sides.
- `apps/client/src/views/root.tsx`: our listener, with `keepWanted(location)`.
- `docs/DECISIONS.md`: main's lines, then ours, then three new lines about this merge. Counted line by line against both parents: none lost, none doubled.

New, because the two promises met: **a session that ends while `/shared/<id>` is open**. Main leads back to the page; S11b hands no wanted page of one person to the next.

- The entry keeps the path together with the id of its person (`signinFor`, the user `me.get` named last).
- After the sign-in `me` is read. That person gets the page, anybody else gets `/`.
- This holds through a reload, a sign-in in another tab, the second factor (also one that must be set up first), the password page of the workspace, and passkey, Google or Microsoft on the platform address. That link does not name such a page; it waits in the tab's `sessionStorage` with the id before it.
- Without a word of who it is, the page is left out.
- Any other page is still not kept when a session ends, and nothing is kept after a sign-out.
- The platform address keeps nothing in the entry: behind its guard there is only `/`. `/account` keeps itself in the address, as before.
- A shared address is kept without search and hash, as main has it.

Files beside the conflicts: `src/api.ts`, `src/after-sign-in.ts`, `views/login.tsx`, `views/login-password.tsx`, `views/login-second-factor.tsx`, `views/sign-in-form.tsx`.

## Changed tests

`apps/client/test/shared-sign-in.test.tsx` (main's):

| from | to | reason |
| --- | --- | --- |
| a fake API client that raises `unauthenticated` itself | the real client against a fake `fetch` | the rule "had a session" is in the real client's interceptor; with the fake the tests would not have met it |
| at `/login?next=<shared>` when a stranger opens the link | at `/login`, the browser's entry keeps `<shared>` for whoever signs in | where the path is kept |
| the same address when the session ended (three cases) | at `/login`, the entry keeps `<shared>` for `u1` only | the same, and S11b's rule |
| signed out at `/p/7?view=1#row`, `/settings/members`, `/builder`: afterwards `/` | afterwards that page | S11b keeps every page asked for without a session. **A change of behaviour, not of form.** Title changed: "the sign-in page, and then that page" |
| ill-formed shared addresses: only `/login` is asserted | also signs in; no share is asked for | they are kept like any other page now |
| a request refused during the sign-out: at `/login?next=<shared>` for a moment | at `/login`, nothing kept, from the first moment | S11b: nothing after a sign-out |
| session ended on another page, sign-out, app host: at `/login` | also: the entry keeps nothing | stricter |

New there: ten cases for "its person" and "somebody else": plain, reload, other tab, second factor, set-up, platform address. With the check of the person switched off, seven tests of the file fail.

`apps/client/test/shared-screen.test.tsx`: `forgetSession` is imported from `src/api.ts` instead of `src/views/root.tsx`; this track moved it (S14).

`apps/client/test/next-path.test.ts` (ours): only additions.

## Merged without a conflict

- `shared-screen.test.tsx`: the import above.
- `docs/ARCHITECTURE.md`, screens of shares: said `/login?next=`; it says now what the code does.
- Copies of `signinNext` in `login.tsx` and `login-password.tsx` would have dropped the person and handed the page to anybody. They go through `keptOf` now, and so does the second-factor page.
- Looked at, nothing to do: other callers of the named functions; `/settings/shared` and `/shared/<id>` stand under the guard; main's regions (a workspace of another region has `workspaceMethods: null`, which our pages already take); feature keys, permission lists and frozen contracts (`pnpm check` is green); `pnpm i18n:test-language` changes nothing.
- `autobuild/plan.json`, `state.json` and `steps/` are this track's, unchanged.

## Commands

- `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate`: done; 8 migration files of main applied to the local database.
- `node autobuild/steps/tui01-checks.mjs light`: exit 0, on the final code.
- `pnpm test apps/client/test packages/runtime/test/offline packages/runtime/test/offline-app packages/i18n/test`: exit 0, 96 files, 2401 tests. The run before it had 4 red: the import above, and three whose made-up `me` names no user, on which the guard stumbled; it now takes that as "nobody", and those tests are unchanged.
- `pnpm test:second-factor`: exit 0, 76 passed, 4 min 40 s (limit 420 s).
- `pnpm test:e2e e2e/signin.spec.ts e2e/picker.spec.ts e2e/two-users.spec.ts e2e/a11y/shared-screens.spec.ts`: exit 0, 23 passed.
- `pnpm bundle:report`: first load 344.32 kB (before 345.0; limit 350). Main made the two signup pages late chunks. `tui01-checks.mjs shell-now` was not run: it is the track session's.
- `pnpm verify` was not run, as asked.

## For the reviewer of sign-in, first

1. `keepWanted` and `lastPerson` in `src/api.ts`: when a page is kept, and for whom. A `me.get` answered after a sign-out began can name the person again; the page is then still kept for that person only, and the end of the sign-out replaces the entry.
2. `withKept`, `keptOf`, `takeLongNext` in `src/next-path.ts`: a page with a person never comes out without that person's id.
3. `goOnAfterSignIn` in `src/after-sign-in.ts`: the reading of `me` before the way on, and the way to the second factor when `me` is refused for it.
4. The first factor and the platform link: neither address may name a page kept for one person.

Not proven: the case of the ended session is proven with the real router and client against a fake server, not in a browser. The browser test of main (`shared-screens.spec.ts`) covers the stranger who opens the link. When such a person sets a password on the platform's page (a workspace without passwords), they arrive on `/`, not on the shared page.
