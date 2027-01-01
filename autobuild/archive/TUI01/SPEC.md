# TUI01, part B: signing in and one's own account

Part 59, the second half of track TUI01. Part A (the shared shell, QU01.1 to QU01.8) is in main since pull request 256; its run is
`autobuild/archive/TUI01A/`. This file replaces section B of `autobuild/specs/TUI01/SPEC.md` for the run and wins over the first cut.
Written on 25 December 2026 against the code of f85fe1386 (chain F's bundle 2). Steps TUI01S10 to TUI01S23 (S11 in two halves, S14 with S14b, no S16).
Reviewed by three critics on the same day: `autobuild/PLAN_REVIEW.md`.

Sources, in this order: `docs/REQUIREMENTS.md` 4.2, 12 and 23; the code; `docs/design/part-05.md` 2.3, 4.5 to 4.8, 9.2; the first cut
(`docs/design/part-59-screens-first-cut.md`, "TUI01"); `autobuild/handoff/TUI01/`; the mock-ups SignIn, DesignClient, Components.
How the steps fit together, the shared pieces and the working rules: `autobuild/steps/TUI01B-DESIGN.md`.

## Requirements

| Id | Requirement | Steps |
| --- | --- | --- |
| QU01.9 | Two people, one browser: when somebody signs in or out in one tab, every other tab of that address follows at once, also with the same role and with the change feed on. Nothing of the first person is painted for the second, on the platform address either. Coming back to a window asks who is signed in. | S10 |
| QU01.10 | The sign-in page offers the methods the workspace accepts, in the look of the mock-up and with the workspace's logo, name and colours; "Stay signed in" where the policy offers it. With the emailed code alone it works as today. After signing in, a person arrives at the page they asked for, or in the workspace they came from, never through somebody else's session. | S11, S11b |
| QU01.11 | A person signs in with a password, and sets or resets it with an emailed code, also when they have forgotten it while setting up an authenticator. | S12 |
| QU01.12 | A person sets an authenticator up of their own free will, removes it, and gets ten new backup codes, shown once. The page for the code and the set-up that chain F built is used, not built again. | S11b, S15 |
| QU01.13 | Passkeys, Google and Microsoft work from the platform address and lead back to the workspace. A refused sign-in says in plain words why and what else works, also for a network that is not allowed. | S11, S13 |
| QU01.14 | One answer for the whole app when a sign-in is too old or too weak: the person signs in again on the spot, and what they typed on the page is still there, also with an authenticator. | S14, S14b (offline changes) |
| QU01.15 | The account page on the platform address: password, authenticator, backup codes, passkeys, linked accounts, and the way into a workspace that accepts passkeys only. | S15 |
| QU01.16 | A person sees where they are signed in, ends one sign-in or all others, and reaches the page from the user menu; an administrator signs a member out of the workspace. | S15, S17 |
| QU01.17 | An administrator sets the sign-in rules of the workspace, sees before saving how many sessions it ends, cannot lock themselves out, and can loosen kept rules without the feature. | S17 |
| QU01.18 | Staff sign in with a passkey, manage their passkeys, and take the authenticator off a member who lost it. The staff header is usable on a phone. | S18 |
| QU01.19 | The address in a notification's email and push message opens the member's notifications, with the one that was meant. | S17 (menu entry), S19 |
| QU01.20 | A record's page says which record it is and its status; a visitor learns in plain words that signing up is switched off. | S20 |
| QU01.21 | No page tells a stranger whether an address has an account; all of the above in English and right to left, without a serious accessibility finding, on phone and desktop, within the first load of 350 kB. | S11 to S21, S22 |

## KPIs

| Id | Target | Measured by |
| --- | --- | --- |
| K1, K2 | 0 leaks; 100 % | S22 |
| K6 | navigation p95 at most 150 ms, first load at most 350 kB gzip; 347.96 kB before part B, 344.46 kB after S10 on main 5067f0a71; S11 to S21 together add at most 2.9 kB to that, each its budget | each client step, S22 |
| KTUI01B1 | Sign-in browser suite (`pnpm test:second-factor`): every test passes three times in a row, each time in at most 420 s (75 to 85 s before) | S22 |
| KTUI01B2 | 0 serious or critical accessibility findings on the new screens, 1280 and 390 px, English and `ar-XB` | S21, S22 |
| KTUI01B3 | No test lost or newly skipped; `test:e2e` under 2,400 s (2,291.6 s and 2,136.9 s before; part B adds at most 40 s: S10 30, S20 10) | S22 |

## What the code already has (nothing is built for it)

- First cut step 3, the second factor after sign-in and the required set-up: `views/login-second-factor*.tsx`, its calls and its QR code (chain F).
- Every procedure and route. No migration, no new procedure and no server change of behaviour is needed: S17 adds two lines of the shell's registry, its own and that of S19.
- "Somebody else signed in" inside one tab: `followOwner`, `onOtherUser`, `useOwnerOf` empty and redraw everything in one tick.
- In the staff header the menu button and the user menu are 44 px on a phone and the page has one `<main>` since part A (orders 183 and 231); the language switch is left (S18).

## Not in this part, with the reason

| What | Reason |
| --- | --- |
| Client header 21 px too wide at 360 px | Repaired in pull request 263 |
| Page for a closed workspace, and its row in the picker (orders 431, 574) | Needs TUI08's `tenants.mine`, which is not in this tree |
| `<SignInNote />` and the start in `app.tsx` (order 121) | TUI19 is not in this tree, so there is nothing to keep. TUI19 puts its line at the place `TUI01B-DESIGN.md` 3 names |
| Settings entry `/settings/shared` (TAS5, wish 2) | Its page and text are not in main; TAS5 adds the line itself with `registerShellEntries` |
| Company sign-on buttons and `ssoRequired` as a choice | TUI03. The policy page keeps the stored value as it is and says that it holds |
| The page `/settings/network` | TUI02. The policy page links to it as soon as its shell entry is there |
| "Me" as a choice in the builder's condition (note 7) | Built already on TUI05's branch (`packages/builder/src/condition`), which replaces the editor of today |
| A spent or refused hand-off answers a browser with bare JSON | It is the frozen contract `docs/contracts/tenancy.md` 6.3 and server code of signing in. The picker asks `tenants.handoff` first, so only a network rule, an expired link and a change in between reach it. Reported to the keeper |
| Renaming a passkey, unlinking Google or Microsoft | The server blocks these routes on purpose |
| The signal between tabs in the staff console | The console asks when a page opens (30 s); no order names it |
| A notice before the sign-in of sign-up that sign-up is off | `signup.status` says it to signed-in people only (S20 asks it before the company's form); earlier would need a new field in a contract |
| The last page kept for a person whose session was ended by new rules | Nobody can tell that the same person signs in next; the question before saving says that unsaved text is lost (S17) |
| Grouping several sign-ins of one browser | The server's rows have no mark of the browser; the page speaks of sign-ins and says why one browser may appear twice (S15) |

## Out of scope

Deployments, paid services, `SIGNIN_METHODS` on a hosted project (owner work 12.T05-1), changes of `docs/design/**`.
