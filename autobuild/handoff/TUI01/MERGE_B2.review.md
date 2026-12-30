Changed: apps/client/src/views/signup/signup.tsx, apps/client/src/views/signup/signed-in-as.tsx, apps/client/src/views/signup/who.ts, apps/client/test/signup-accounts.test.tsx, apps/client/test/signup-offer.test.tsx, apps/client/test/after-sign-in.test.tsx, apps/client/test/login-password.test.tsx, e2e/second-factor/arrival.spec.ts, docs/DECISIONS.md

Review of merge 054d7deac698ce6520c4995ed5d3ef20c1f9f5b3 (1ddd180765, TUI01 part B, with 5cc3702deb, main and TUI08's cut), done without having seen the work. Nothing is committed; the changes are in the working tree of /home/user/tui01m.

## Verdict for sign-in and permissions

**Approved, with the repair of finding 1 in the working tree.** No way was found by which the merge lets a person in, hands a page, a form or a payment page of one person to another, or sends the browser to an address it should not go to. One promise of this track did not reach the signup pages (finding 1); it is repaired and proven in a browser.

No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) is changed by the merge or by this review. Nothing is copied from elsewhere; `THIRD_PARTY.md` needs no row.

## Findings

1. **Medium, repaired. The signup pages did not hear the other tabs.** They told the other tabs of their own sign-in and sign-out, and listened to none. After a sign-out in another tab of the platform address, `/signup` kept the address and the entries of that person on screen, also when the tab was looked at again; `/signup/done` kept its payment page until then. No data could be read or sent with it (every press asks the server first), so it is a matter of what one person sees of another on a shared browser, as the picker and `/account` already guard against.
   - Now: while a signup page shows somebody, it asks the server who is signed in when another tab tells of a sign-in or a sign-out (`onOtherTabs` in `views/signup/who.ts`, used by `signup.tsx` and by `useSessionEmail` of `signed-in-as.tsx`). The message is never believed. A sign-out told so, with nobody signed in, leaves nothing of the form and drops the kept copy, exactly as the "Sign out" button of the page does. A tab nobody looks at asks too.
   - Kept as TUI08 built it, and still asserted by its own tests without a change: a session that only ended changes nothing until the next press; the sign-in step is left alone, because somebody may be typing there; no answer changes nothing.
   - A first attempt went further (hide the form whenever the tab is looked at again and nobody is signed in). TUI08's test `an open form seen again shows nothing of the user before` asserts the opposite on purpose, so that attempt was withdrawn and not the test.
   - Tests: 8 new cases in `signup-accounts.test.tsx` (`beside the other tabs of the platform address`), with the real router, root, API client and `session-signal`; one browser test in `e2e/second-factor/arrival.spec.ts`. Each fails when its part of the repair is switched off, the browser test too (run once without the repair: red).
   - First load: the code is in the late chunk of the signup pages. `Shell: 339.4 -> 339.4 kB`.

2. **Low, claim corrected, code left. Repair 4 of MERGE_B2.md does not hold end to end.** The note and its line in `docs/DECISIONS.md` say that what the signup form kept stays over the new password page. It stays on that page, and is dropped one step later: the guard of `/login` finds nobody signed in, and that drops what is kept for anybody. It is the same on main for the way over `/login`, and it is the stricter side; the address of the signup still names what its link asked for. Nothing was changed in the code. Three cases in `login-password.test.tsx` now say what really happens (stays only where the sign-in page asks nobody, `again`; goes otherwise), and a new line at the end of `docs/DECISIONS.md` corrects the earlier one.

3. **Low, tests added. Three things the merge built had no test** (each was changed back on purpose and every test stayed green):
   - a refused hand-off for want of a second factor, where the workspace's own page is an address the browser is not sent to: the picker must say that it did not open, not wait for a page that never comes;
   - the company's sign-in from the picker with such an address: the person signs in on the platform address for that workspace;
   - the password page's use of `forgetBefore` (see 2).
   Two cases in `after-sign-in.test.tsx`, three in `login-password.test.tsx`; each fails now when the code is changed back.

4. **No change. `src/outgoing.ts`, plain `http` on `127.0.0.1`: right.** The stand-in for Google and Microsoft of the local stack has no other address, and since the merge the way to a provider goes through this rule too (before, this track took any `http` address there, so the merge is the stricter one). It cannot matter on a hosted address: every address that reaches the rule comes from our own API (payment service, hand-off, provider, account page), never from the address bar or from what a tenant sets; the hand-off always takes the scheme of the page, so on `https` no token goes over `http` whatever the host; `127.0.0.1` never leaves the machine and is no wider than `localhost`, which was allowed before. Only the exact address is taken: names that begin or end like it, and other private addresses, are refused, and tests say so.

5. **No change, for the record.**
   - The two links from a workspace to the platform address (`platformLink`, `platformPasswordLink`) are built from `platformUrl` of the options route and do not pass `outgoing.ts`. It is the server's own origin, no visitor or tenant can set it, and the links carry no token.
   - The account entry of the user menu does nothing when its address is refused (`views/shell.tsx`); the hand-off note says so. No text is shown.
   - On `/signup` a session that ended without a sign-out leaves the form on screen until the next press. That is TUI08's rule and test (finding 1).

## The promises, as checked

- **One way back after a sign-in; a wanted page of one person never handed to the next; nothing kept after a sign-out.** `goOnAfterSignIn` is the only way on from `/login`, the second-factor page and the invitation; main's `forgetBefore` sits inside it. On a workspace and with `workspace` it drops everything; only on the way back to `/signup` or `/signup/done` of the platform the kept entries stay, and `readAsked` gives them to nobody but the user they name. `signOut` drops them. Changed back, tests fail (3 for `forgetBefore`, 1 for the sign-out).
- **Tabs tell each other.** Signing in and out on the signup pages announces (test of the merge); the pages now also listen (finding 1).
- **The window to sign in again** is not raised by `signup.*`; the signup pages lead to the second factor themselves. Changed back, 1 test fails.
- **A first factor waiting for the second counts as signed in nowhere.** From the signup form a challenge goes to the second-factor page with the marker and comes back to the same address, with offer, plan and seats; a session that lacks its second factor is sent there before and after the sign-in. Proven in a browser now (the hand-off note had left it open).
- **Nothing tells a stranger whether an address has an account.** The signup's sign-in sends the same two requests as `/login`, once each (the changed test still compares method, headers and body, all but the time limit object); sending a code has one text; the other refusals come after the code was proven and use the sign-in form's texts. Changed back to "anything but a refusal is a session", 6 tests fail.
- **TUI08: signing up, trials, closed workspaces.** No line of main is lost in `signup/*`, the billing pages or the router; its tests pass unchanged in what they assert.
- **The cut of the first load.** `after-sign-in`, `session-signal`, the window to sign in again and the signup pages are late; `forgetBefore` moved out of the shell. A message is drawn plainly without its late file, the refresh prompt and the sign-out wait for none. 339.4 kB of 350.

## The claims of MERGE_B2.md

- Conflicts: as described; `git show --remerge-diff` shows nothing else decided by hand.
- Lines lost: none. Every line either parent added is in the merge, checked file by file over `apps`, `packages`, `e2e`, `tools`, `docs` and the catalogs (line sets against the merge base 18e051dd6d); what is missing is only in the files of the remerge diff and was replaced on purpose. `docs/DECISIONS.md` and both catalogs: none lost. No file deleted by one side came back. No caller is left on `views/login` or `views/root` for `showSwitch`, `forgetSession` or `forgetBefore`.
- Repairs 1, 2, 3, 5 and 6: true. Repair 4: finding 2.
- "With repair 3, or the keeping of the entries, switched off, tests fail (one and three)": confirmed.
- Changed tests: each compared with its parent's version. No assertion is weaker. `login-password.test.tsx` changed the name of the workspace because plain `http` to a host elsewhere is refused now; the old name lives on in the new test of that refusal.
- `ownWork` on main's new pages that write (billing, change of plan, module settings): true.
- This review changed one existing test file besides adding cases: `signup-offer.test.tsx` got one more member in its fake of `src/api` (`sessionSignal`, no other tab). No assertion changed.

Ran: `pg_ctlcluster 16 main status` (was running, left running); `pnpm test apps/client/test` before any change: exit 0, 88 files, 2433 tests; after the changes: exit 0, 88 files, 2446 tests; `node autobuild/steps/tui01-checks.mjs light` on the final tree: exit 0 (typecheck 0, lint 0, check 0); `pnpm test:second-factor`: exit 0, 77 passed, 4.8 min (limit 420 s; the new test 3.5 s); the new browser test alone with the repair switched off: 1 failed, as it should; `pnpm test:e2e e2e/signin.spec.ts e2e/picker.spec.ts e2e/two-users.spec.ts e2e/signup.spec.ts`: exit 0, 26 passed, 2.8 min; `pnpm bundle:report`: exit 0, 339.4 kB; 19 runs of single test files with one line of the code changed back each (all restored, `git status` shows only the files named above). `pnpm verify` was not run. No server is left running; none was started outside the suites.

Files read: autobuild/steps/TUI01B-DESIGN.md; autobuild/handoff/TUI01/MERGE_B2.md (after the code); apps/client/src: api.ts, after-sign-in.ts, outgoing.ts, host.ts, next-path.ts, router.tsx, session-signal.ts, sign-in-again.ts, signin-options.ts, social-calls.ts, use-factor-end.ts; views: root.tsx, login.tsx, login-password.tsx, login-second-factor.tsx, picker.tsx, shell.tsx (the changed part), sign-in-form.tsx (the calls and the links), track-pages.ts, signup/signup.tsx, account-form.tsx, done.tsx, signed-in-as.tsx, who.ts, rules.ts, asked.ts, restored.ts; packages/ui/src/components/ui/sonner.tsx; packages/server/src: middleware/session.ts, auth/instance.ts and routes/signin.ts (the addresses), procedures/me.ts (the account address); apps/client/test: signin-callers, signup-accounts, signup-offer, after-sign-in, login-password, outgoing, sign-in-again (changed parts), next-path, billing-kept, session-channel; e2e/second-factor: arrival.spec.ts, people.ts; e2e/ui.ts; e2e/signup.spec.ts (titles); playwright.second-factor.config.ts; both parents' versions of every file of the remerge diff.
