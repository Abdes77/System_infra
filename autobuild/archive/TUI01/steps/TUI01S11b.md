# TUI01S11b · Where a person arrives after signing in

## Outcome

After signing in, a person is on the page they asked for, or in the workspace they came from. Nobody enters a workspace through somebody else's session on the platform address. The second-factor page can be opened of one's own free will.

## Read

- autobuild/steps/TUI01B-DESIGN.md, sections 1, 2, 5, 7: sections 1 and 2 are this step
- apps/client/src/next-path.ts, router.tsx (lines 85 to 200), views/root.tsx (listener `unauthenticated`, around line 100), views/login.tsx and sign-in-form.tsx (S11), session-signal.ts (S10), views/picker.tsx, host.ts (`redeemUrl`)
- views/login-second-factor.tsx: `goOn`, `check`, `refused`, `settle`, the view `codes` and its blocker; apps/client/test/login-second-factor.test.tsx
- packages/server/src/auth/handoff.ts lines 226 to 249 (when a hand-off is refused), packages/server/src/routes/signin.ts (`workspaceMethods`, `workspace: null`)
- apps/client/test/signin-callers.test.tsx, next-path.test.ts; e2e/second-factor/flow.spec.ts, e2e/picker.spec.ts

## Owns

- apps/client/src/after-sign-in.ts (new), next-path.ts, router.tsx, views/root.tsx, views/login.tsx, views/picker.tsx
- views/login-second-factor.tsx and login-second-factor-calls.ts (search keys, `setup`); views/settings/accept-invitation.tsx and views/signup/signup.tsx (the way on)
- apps/client/test/** of these files, packages/i18n/locales/**, e2e/second-factor/arrival.spec.ts (begun in S10), a11y.spec.ts, e2e/picker.spec.ts, lines at the end of docs/DECISIONS.md

## What to build

1. `SigninSearch`, `goOnAfterSignIn`, `openWorkspace`, `platformLink`: sections 1 and 2 to the letter. S12 to S15 build on these names. `platformLink` has no caller yet but its tests.
2. `/login` with a session: on as today, unless `again` or `error`. On the platform with `workspace`: "Continue as <address>" and "Somebody else", as section 1 says. A sign-in finished on this page goes straight on; the return from Google and Microsoft comes with S13 and its mark (section 1), so until then every arrival with a session asks.
3. The kept path, with the two cases of section 2 told apart in the route guard **and** in the listener of `Root`. TAS5's `shared` survives the second factor and every way in; until its page is in main the address answers "not found", and that is right.
4. A refused hand-off, each branch of section 2, in the picker and after a sign-in. "Add a passkey" appears with S15; leave its place in the code.
5. `setup=1` on `/login/second-factor`: a full session does not go on by itself. The page shows the set-up and the backup codes to the end, also after a reload and after a lost answer; then it goes on as usual. A full session that has an authenticator already reads so and has a way back. Without `setup` nothing of today's page changes.
6. Callback paths have at most 512 characters after encoding. `platformLink` and S13's return path leave `next` out when it is too long and keep it in `sessionStorage`.

`NOT FROM BLOCKS`: as the sign-in page (TUI01S11).

## Done when (do NOT run `pnpm verify`)

- `pnpm test apps/client/test` passes, with tests: every search key taken and refused; every branch of a refused hand-off, "too old" told apart from "not accepted"; a session on the platform that is somebody else's; the kept path with a slow answer, an expired cookie and a start from the copy on the device, and dropped after a sign-out and an ended session; `setup` never skips the codes
- every case of `e2e/second-factor/flow.spec.ts` of today passes unchanged
- `pnpm test:second-factor` passes with `arrival.spec.ts`: a page asked for without a session is reached after signing in, also with a second factor; the platform with `workspace` and `next` ends in the workspace; an unknown workspace ends in the picker with its sentence; two people, the first one's session left on the platform: the second is asked and does not enter as the first; a set-up of one's own free will, to the codes
- `pnpm test:e2e e2e/signin.spec.ts e2e/picker.spec.ts` passes, `signin.spec.ts` without a change to it
- scans of the new views in both languages at 1280 and 390 px, inside `a11y.spec.ts`
- `node autobuild/steps/tui01-checks.mjs light` exits 0; the report has the lines `Shell: ...` and `Verify: by TUI01S12`

## Out of scope

Password (S12), the buttons of passkey, Google and Microsoft and `error` texts (S13), the account page (S15), company sign-on (TUI03).
