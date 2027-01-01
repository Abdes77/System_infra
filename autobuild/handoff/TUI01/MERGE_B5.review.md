Changed: e2e/a11y/watch.ts, e2e/a11y/scan.spec.ts

Review of merge 3abacba78a (2db8625bd2, TUI01 part B after S21, with ebb138158a, main; merge base ac70546eec), done without having seen the work. Only the join was reviewed: main's own content was reviewed in main. Nothing is committed; the two changes are in the working tree.

## Verdict for sign-in and permissions

**Approved, with the repair of finding 1 in the working tree.** No way was found by which the join lets a person in, hands a page or an answer of one person to the next, or keeps a session that should have ended. What main changed on the server makes a sign-out succeed more often and judges handed-on roles later (in the writing transaction); it changes no code, shape or limit that a page or a test of this track reads. This track changed two server files only (`procedures/signin.ts`, `procedures/notifications.ts`: one entry of the shell each), which nothing of main's change rests on. The one finding is in the browser tests' helper, not in the product.

Frozen contract files: untouched by the merge and by this review. Nothing is copied from elsewhere.

## Findings

1. **Repaired. Main's watcher of a page and this track's test of the two factors did not go together.** `watch` (`e2e/a11y/watch.ts`, new in main, called by every sign-in of `e2e/helpers.ts`) notes the page's timers by its own `setTimeout`, which asks `performance.now()`. `again.spec.ts:94` signs in (the notes begin), then takes the clock (`context.clock.install()`), then opens a new document. There the notes come before the clock, the clock takes the noting `setTimeout` for the browser's, and sets a timer of its own while it is asked the time: the notes ask the time again, and the page ends with `RangeError: Maximum call stack size exceeded`. Main's own tests take the clock before the first sign-in, or stay in one document, so main was green.
   - First run of `pnpm test:second-factor` on the merge: 135 passed, 1 failed (that test), 328.9 s.
   - Now: the notes ask the time once (`now` in `note`); asked again from within that question they give the last answer. Without a clock in the test's hands nothing changes: the second question never comes. With one, the clock's own timer (due every tenth of a second) stands in the notes, so such a page is never said to have nothing coming and gets its full half second: a scan waits longer there, never shorter.
   - Tests that fail without it: `again.spec.ts:94` (above), and a new one of the helper's own, `a clock the test takes after the notes of the page began is asked the time once` (`e2e/a11y/scan.spec.ts`, 0.7 s; with the repair taken out: 1 failed, restored).
   - The test of this track is unchanged.

2. **No change, for the record.**
   - `apps/admin/test/passkeys.test.tsx` (this track) ends a case with `unmount`, main's other staff tests now with `endCase` of `staff-page.tsx`, which also takes away a page that a case over its time limit was still drawing. Nothing is red; a case of that file that runs into its limit could leave its page for the next. A follow-up for the track, no fault of the join.
   - The sign-ins of `e2e/second-factor/people.ts` go through `signIn` of `e2e/helpers.ts`, so their pages are watched from the sign-in on; a document that was open before is not known whole and gets the full half second.

## Claims of MERGE_B5.md, checked

- `git show --remerge-diff HEAD`: three files differ from the merge a machine makes: the hand-over itself, `docs/DECISIONS.md` and `e2e/admin/tenants.spec.ts`. True.
- `docs/DECISIONS.md`: 19256 (base), 19395 (ours), 19275 (main), 19414 (merge) lines; main's 19 lines first, then ours; the lines that stand twice are the same 57 as before the merge. True.
- `e2e/admin/tenants.spec.ts` is main's file, byte for byte. Ours had 23 `expect`, main and the merge 20; the three that went are the waits inside `pageWith` (a first row is there, the page before is gone) and one `acme is visible` that main asserts too, after its own look by hostname. The four tests and every assertion of substance (both seeded tenants in the list, the search narrows, the create form, the refused subdomain, what support may not do, "Sign in as") stand. The file passes (4 of 4).
- Nothing lost, by script (in the scratch folder, not kept): of 260 files changed by this track and 136 by main, 6 by both. Every file changed by one side alone is that side's blob in the merge; in the 6, every line either side added stands in the merge, but `pageWith` and its calls (above). Text keys: 9191 in `en.json` and in `ar-XB.json`, none of either side missing, none with a value other than its side gave. Tests: no test or spec file has fewer `test(`/`it(` than on either side.
- `node autobuild/steps/tui01-checks.mjs light`: exit 0 again after the repair (typecheck 21 s, lint 35 s, check 130 s).

## The join, read

- **Sign-out.** Main lets `POST /api/auth/sign-out` through the build check and through the gate of a workspace that may no longer be used, and gives the portal's sign-out a stage and a limit of its own. The client's `signOut` (`apps/client/src/api.ts`) empties the device whether or not the server answered, so an answer 200 where there was 409 or 404 before changes nothing it reads; the session of the person who leaves now ends in those cases too, which is what sections 1 and 5 of the design want. Every other call of an old build is still answered `REFRESH_REQUIRED`.
- **Limits.** `route-limiter.ts` got a clock for tests, no other number or key. The portal's sign-out limit (60 a minute) is new and its own; no test of this track signs out of a portal.
- **Company sign-on, directory, API keys.** `connectionSave`, `directoryMapSet`, `scimTokenCreate` and `apiKeys.create` judge the caller's cover in the transaction that writes; the refusals keep their codes (`exceeds_own_rights`, `FORBIDDEN`), and `freshContext` still asks for a fresh sign-in first, so the window to sign in again opens as before. No page of this track calls them (searched `apps/client/src`, `apps/admin/src`).
- **Not touched by main:** `packages/server/src/auth/*`, `procedures/signin.ts`, `me.get`, `GET /api/signin/options`, `signin/policy*`, the session stage. What the sign-in form, the rules of the workspace, the account page and the window to sign in again read is as S21 left it.
- **Contract.** `builder.rollback` got an optional `expectedVersion`; `api-contract-admin` grew for the deletion of a tenant. Neither is read by a page of this track.
- **Scans.** With `leastMs: 0` `atRest` asks what it asked before main's change: 100 ms without a sign of loading, an animation or a change. The one caller (`a11y-rules.spec.ts`, after `takePicture`, which has just waited with the default) is served as before. Main's shorter wait is given only to a document watched from its start with no request on its way and no timer due; the documents of these scans are opened before the first look, or are held by the rule above.

## Files read

`CLAUDE.md`; `autobuild/handoff/TUI01/MERGE_B5.md`, `MERGE_B4.review.md` (its form); `autobuild/steps/TUI01B-DESIGN.md` 1 to 5 and 7; main's diff of `packages/server/src/app.ts`, `middleware/build-check.ts`, `middleware/route-limiter.ts`, `middleware/workspace.ts`, `delegation.ts`, `procedures/signin-sso.ts`, `sso/connections.ts`, `scim/tokens.ts`, `routes/scim.ts`, `api-keys/store.ts`, `portal/app.ts`, `portal/routes/signin.ts`, `packages/api-contract/src/contract/builder.ts`, `test/workspace/session.test.ts`, `test/request-path/request-path.test.ts`, `apps/admin/test/staff-page.tsx`, `e2e/helpers.ts`, `e2e/admin/helpers.ts`, `e2e/a11y/scan.ts`, `watch.ts`, `scan.spec.ts`; this track's diff of `procedures/signin.ts` and `notifications.ts`; `apps/client/src/api.ts` (sign-out, refusals); `e2e/second-factor/scans.ts`, `a11y-rules.spec.ts`, `again.spec.ts`, `people.ts` (sign-ins); `e2e/admin/tenants.spec.ts` on all four sides; `e2e/a11y/formulas.spec.ts`, `e2e/two-users.spec.ts`, `e2e/website-chat.spec.ts` (where they take the clock); the clock that the browser tests' library puts into a page.

## Commands

Ran: `pnpm test packages/server/test/auth packages/server/test/shell packages/server/test/workspace packages/server/test/procedures packages/server/test/portal packages/server/test/scim apps/client/test apps/admin` (369 files, 8298 tests passed, 566 s); `pnpm test:second-factor` (first: 135 passed, 1 failed, 328.9 s; after the repair: 136 passed, 330.7 s of 420); `pnpm test:e2e e2e/admin/tenants.spec.ts e2e/a11y/scan.spec.ts` (21 passed, 72.9 s); `pnpm bundle:report` (first load 342.87 kB, as before; target 350); `node autobuild/steps/tui01-checks.mjs light` (exit 0). Not run: `pnpm verify`, the whole browser suite. Every server was started and stopped by its suite; none is left.
