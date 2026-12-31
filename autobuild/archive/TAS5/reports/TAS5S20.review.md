# TAS5S20: review

Asked first: can the test pass with a wrong app? In two places it could, and in one place a right app could fail. All three are repaired in `e2e/a11y/shared-screens.spec.ts`. The screens themselves have no fault that this review found.

1. **Medium: a share form wider than the phone passed.** The width at 390 px was read from the `scrollWidth` of the page alone. The form is a `position: fixed` dialog, which never widens the page, and the check of the button only sees a large overshoot. Now `placesOf` of `e2e/a11y/scan.ts` also reads the place of the open dialog at 390 px, in both languages. Proof: with `min-w-[26rem]` on the dialog (416 px) the test is red at the new line ("a dialog off its place"), after every older check before it had passed.
2. **Medium: a row that says "Taken back" before the server answered passed.** After the aborted request only the confirmation was looked at. Now the row behind it must still say "Sent". Proof: with the row changed at the press (`onMutate` in `settings/shared.tsx`) the test is red, received "Taken back". The row is no longer looked up inside the role `main`, because the page behind an open dialog is hidden from the roles.
3. **Low: a possible chance failure at "Sent".** The mail is in the inbox before the share is settled, and the page asks again after 5 s, which is also the default limit of `expect`. The wait for "Sent" is now up to 15 s; it costs nothing when the state is there. Found by reading, not seen in a run.

Both changes of the app were tried by hand and put back: `git status` shows nothing under `apps/` or `packages/`. `docs/DECISIONS.md` has one new line, `TAS5S20 (review)`.

## Read and found right

- The hidden block: its label, the field's name and id and the record type's id are looked for in the page's text and in the body of `screens.sharedGet`; the absent figure and "Share" are asserted again after the scans.
- The link is taken whole from the mail and opened in a new context without a session; the address after sign-in is compared exactly, so a search string would be red.
- Four screens, each scanned in both directions of writing; no rule or element left out, no fixed pause, no `withPlan`.
- `workspaceFeatures` in `tools/e2e/reset.mjs` replaces `galleryFeatures`, no copy; it merges into the seed's override. `tools/accept/suites.json` differs only in `minPassed` of `test:a11y` (34 to 46). The entry of `test:e2e` is untouched in both files.
- No frozen contract file and no path of the "do not change" list was changed. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Runs after the changes

- `pnpm test:e2e e2e/a11y/shared-screens.spec.ts`, twice, a fresh database each: 1 passed, 21.2 s and 22.2 s.
- `pnpm accept:run --only test:a11y --strict`: pass, 46 passed, 0 failed, 345.8 s of 566 (1.63 times). This run wrote its entry in `docs/acceptance/suites.json` anew.
- `node tools/accept/run.mjs --floor`: exit 1 with the one line the brief allows, `test:e2e: result is fail, not pass`.
- `pnpm test tools/test/e2e-shards.test.ts`: 16 passed. `node tools/checks/e2e-gate.mjs`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

Not run again: the builder's three mutations, the other files of `globex` and `pnpm test:second-factor` (this review changed only the new test, which none of them runs). `test:e2e: not run whole locally`, for the reason in the builder's report.

Verify: no code changed since TAS5S28. This review changed nothing under `packages/` or `apps/`, so the full `pnpm verify` was not run.
