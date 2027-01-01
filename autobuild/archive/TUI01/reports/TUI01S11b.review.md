# TUI01S11b: review

One problem found and repaired; nothing else needed a change.

Shell: 344.06 -> 344.49 kB
Verify: by TUI01S12

Ran: `pnpm test apps/client/test` (before and after the repair: 62 files, 1344 then 1345 tests, exit 0); `pnpm vitest run apps/client/test/after-sign-in.test.tsx` (37 passed; the new case fails without either half of the repair); `node autobuild/steps/tui01-checks.mjs light` (typecheck, lint, check: exit 0, after the repair); `pnpm bundle:report` (344.49 kB, as the builder's line: the repair is in late chunks only); `pnpm test:second-factor` (35 passed, 3.0 min, with all 9 cases of `arrival.spec.ts` and the 8 unchanged cases of `flow.spec.ts`); `pnpm test:e2e e2e/signin.spec.ts e2e/picker.spec.ts` (10 passed, 47.8 s, both files unchanged). `pnpm verify` was not run, as the design's working rules say.

## Problem found

**A refused hand-off was kept for "nobody in particular" (low; a crossing of the person boundary).**
When the server does not say whose session is there, `ownerQuery` answers a person with an empty id. `goOnAfterSignIn` wrote the reason a workspace did not open into the history entry of the picker with that empty id, and the picker showed it to whoever came next with an empty id as well: two unnamed people counted as the same person. The step's own decision says the reason is for the person it was given to, not for the next.

- `apps/client/src/after-sign-in.ts`: the reason is written only for a person with an id.
- `apps/client/src/views/picker.tsx`: an entry is shown only to a person with an id, and only when it is theirs.
- `apps/client/test/after-sign-in.test.tsx`: new case "the reason of somebody the server did not name is for nobody" (the fake server got the switch `unnamed`). It failed before the repair, and fails again when the picker's half alone is taken back.

The price: a person whose name the server could not give at that moment reaches the picker without the sentence. They still see the list and can try again.

## Checked and left as it is

- **Search keys** (`signinSearch`): each key against the table of section 2, taken and refused, on both kinds of address; a refused value is named with `undefined`; `error` of digits alone; `setup` on the second-factor page only. The host name in `workspace` is used for a navigation only after the options route confirmed it; an unknown one is shown as text only.
- **The kept page**: `keepWanted` in the guard and in the listener of `Root`. `branding.get` is the one procedure of the contract with scope `public`, so "any other answer confirms a session" holds. A sign-out counts before the server is asked. The path is read through `safeNext`; the entry is replaced when the sign-in goes on, so it does not stay in the history. Followed through the second factor (it moves into `next`) and through `/login` with a session.
- **The platform's session**: `/login` with `workspace` never goes on by itself; "Continue as" reads the owner again at the press; `again` and `error` show the form; the second-factor page with `workspace` goes straight on only after a code accepted on it, and compares the account again from the backup codes. The hand-off is asked with the host and id the server named, not the address's.
- **A refused hand-off** against `packages/server/src/procedures/tenants.ts` and `auth/handoff.ts`: `second-factor` with and without `methods`, `policy` told apart by `signin.devices` (`current`), `['sso']` for company sign-on, `NOT_FOUND`, anything else. `tenants.handoff` now gets `host` from the picker too: `tenants.mine` only lists hosts that resolve, so nothing that opened before is refused now.
- **`setup=1`**: a full session stays; the account is named and read again before the secret is made; a lost answer is settled from `twoFactorEnabled`, or from the session when the server ended it; too old leads to a fresh sign-in. `get-session` is open to a session that still needs its second factor (`PENDING_ROUTES`), so the reading added for `workspace` does not block a required set-up.
- **Callers**: `goOnAfterSignIn` (login, second factor, invitation), `openWorkspace` (picker, `openNamed`), `toChallenge` with its new second argument (login, invitation, sign-up), `secondFactorTo`, `loginHref`, `secondFactorHref`, `takeLongNext`, `readAccount`. `nextSearch` has no caller left.
- **Section 3, last paragraph**: before a first factor the pages of this step ask `/api/signin/options` and `/api/auth/get-session` only, the same for every address typed; every new sentence about a workspace or a person comes after the sign-in.
- **Tests**: no existing title changed, none weakened; `flow.spec.ts`, `signin.spec.ts` and `picker.spec.ts` are byte for byte as before. The unit tests run the real router and API client against a fake `fetch`, not against mocks of the code under test.
- **Texts and layout**: catalog only, the test language regenerated, logical directions, no "session", "policy" or "TOTP" on a screen.
- **Protected paths**: the step changed none of them, and no frozen contract file. Nothing copied; no dependency added (`THIRD_PARTY.md` unchanged).

## Notes for later steps (no change made)

- The first load stands at +0.43 kB of a budget of 0.4 (inside the 0.05 kB the check allows). S12 has 0.2 kB and little room to spare.
- The picker's buttons for passkey, Google and Microsoft, and "Sign in with a password", lead to a form that has only the emailed code until S12 and S13 read `method` and add their views. The builder's report says so; S13 must act on `method`.
- A reason kept in the picker's history entry outlives a later try of another workspace on the same entry: a reload shows the first reason again, to the same person only.
- A reload while the backup codes are on screen cannot show them again (the server gives them once); the browser asks first. New codes come with S15.

Files read: `autobuild/steps/TUI01S11b.md`, `autobuild/steps/TUI01B-DESIGN.md` (whole), `autobuild/reports/TUI01S11b.md`, `autobuild/steps/tui01-checks.mjs` (light, shell); `apps/client/src/after-sign-in.ts`, `next-path.ts`, `router.tsx` (guards), `api.ts` (interceptor, `signOut`, sign-in calls), `session-signal.ts`, `signin-options.ts`, `host.ts`, `views/login.tsx`, `views/picker.tsx`, `views/login-second-factor.tsx`, `views/login-second-factor-calls.ts`, `views/root.tsx` (listener, `forgetSession`), `views/sign-in-form.tsx`, `views/settings/accept-invitation.tsx`, `views/signup/signup.tsx` (diff); `packages/runtime/src/data/cache.ts` (`ownCache`); `packages/server/src/procedures/tenants.ts`, `auth/handoff.ts` (refusal), `auth/signin-hooks.ts` (`gateSession`, the gated routes), `routes/signin.ts`; `packages/api-contract/src/contract/signin.ts`, `tenants.ts`, `branding.ts`; `apps/client/test/after-sign-in.test.tsx`, `next-path.test.ts`, `login-second-factor.test.tsx` and `signin-callers.test.tsx` (diff); `e2e/second-factor/arrival.spec.ts`, `a11y.spec.ts` and `people.ts` (diff); `packages/i18n/locales/en.json` (diff); `docs/DECISIONS.md` (the step's lines).
