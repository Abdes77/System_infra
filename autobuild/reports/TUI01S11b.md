STATUS: DONE

Shell: 344.06 -> 344.49 kB
Verify: by TUI01S12

## Done when

- **`pnpm test apps/client/test`**: exit 0, 62 files, 1344 tests passed. New cases:
  - `next-path.test.ts`: every search key taken and refused, on a workspace and on the platform; how the keys are passed on; the order shared, kept page, `next`.
  - `after-sign-in.test.tsx` (new, 36 cases; real router and real API client against a fake server):
    - the kept page: with a slow answer, an expired cookie (401), and a start from the copy on the device; dropped after a sign-out and after an ended session;
    - every branch of a refused hand-off, "too old" told apart from "not accepted", after a sign-in and in the picker;
    - a platform session that is somebody else's, also when that person signs in between the question and the press;
    - `shared`, `again`, `error`, and `platformLink` with its 512 characters.
  - `login-second-factor.test.tsx`: nine cases of `setup`; a lost answer never skips the codes and never shows codes that do not work.
- **`e2e/second-factor/flow.spec.ts`**: its 8 cases pass and the file is unchanged.
- **`pnpm test:second-factor`**: exit 0, 35 passed (3.0 min; 23 in 2.0 min after S11; limit 420 s). `arrival.spec.ts` went from 2.8 s to 27 s, `a11y.spec.ts` grew by about 39 s. All five cases the brief names are in `arrival.spec.ts`; the set-up of one's own free will runs on a workspace and on the platform, with a reload and a lost answer.
- **`pnpm test:e2e`** on `signin.spec.ts`, `picker.spec.ts`, `signup.spec.ts`, `two-users.spec.ts` and `a11y/client.spec.ts`: exit 0, 36 passed (5.1 min). None of these files changed, so nothing was added to that suite's time.
- **Scans**: the question whose session it is, the picker with an unknown workspace, a sign-in too old and the accepted methods, the own set-up, and "already set up", each in both languages. As in the rest of that file, 1280 px is light and 390 px is dark; the other two combinations are not scanned.
- **`node autobuild/steps/tui01-checks.mjs light`**: exit 0 (typecheck, lint, check).
- **First load**: 0.43 kB more than after the review of S11 (344.06 kB). The budget is 0.4 kB; `tui01-checks.mjs shell TUI01S11b` allows 0.05 kB for rounding and exits 0.

`pnpm verify` was not run, as the brief says. Pictures of the new views, taken with a temporary spec that is deleted again: `.tmp/pictures/tui01b/{ask,setup,old,methods}-{1280,390}.png` (one sentence of the set-up was reworded afterwards).

NOT FROM BLOCKS: sign-in page, second-factor page, workspace picker: as the sign-in page (TUI01S11): no workspace configuration exists there to draw from.

## Deviations:

- **A refused hand-off is explained on the picker only**, also after a sign-in on `/login` or the second-factor page. S15 adds "Add a passkey" in one place, marked in `views/picker.tsx`.
- **The buttons for passkey, Google and Microsoft on the picker lead to `/login?...&method=<m>&again=1`, which offers only the emailed code until S13.** S13 has to act on `method`.
- **`platformLink(method, { platformUrl, search, remember })`** takes what it needs as a second argument; the design writes `platformLink(method)`. `search` must already hold the kept page (`withKept`).
- **`goOnAfterSignIn` returns a boolean**: false when the session was gone or somebody else's before the workspace opened; the caller then starts its page anew.
- **`loginHref` and `secondFactorHref` are in `after-sign-in.ts`**, not in `next-path.ts`, to stay within the first-load budget. The first load has `secondFactorTo(next)`.
- **A path too long for the link** is kept in the workspace's `sessionStorage`, which the platform cannot read. The workspace's own `/` leads on to it. S13's return path is on the platform and needs its own reading.
- **Reloading while the backup codes are on screen loses them.** The browser asks first; whoever confirms then reads that the authenticator is set up. The server shows codes once; new ones come with S15.
- **A set-up refused because the sign-in is older than 15 minutes** leads after the new sign-in to `next`, not back into the set-up: `setup` belongs to the second-factor page only.
- A sign-in with the emailed code is announced to the other tabs twice, by `api.ts` (S10) and by `goOnAfterSignIn` (design, section 2). Messages that arrive together cause one reading.
- Changed outside "Owns": `src/api.ts` (whether this document had a session) and `e2e/second-factor/people.ts` (two helpers).
- `e2e/picker.spec.ts` did not need a change.

Not shown in a browser against the real server: "not accepted" (the scan uses a made-up answer) and the set-up for a workspace without a typed method, because no workspace of the suite has such rules before S13. Both have unit tests.

No existing test title changed. In `next-path.test.ts` the calls follow the new functions with the same assertions; `signin-callers.test.tsx` loads the late pages once before its first case, which otherwise ran out of its waiting time.

Existing code (rule 14): no search; platform-specific glue. Nothing copied, no dependency added. The other choices are the TUI01S11b lines at the end of `docs/DECISIONS.md`.

## Skipped:

None.
