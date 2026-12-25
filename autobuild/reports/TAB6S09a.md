STATUS: DONE

# TAB6S09a: the staff page "Tests of texts"

`/text-tests` in the admin app (`apps/admin/src/routes/text-tests/`), one menu entry for `experiments.read`, catalog `admin.textTests` (en and ar-XB).

## Done when

- `pnpm test --project browser apps/admin/test/text-tests.test.tsx`: 29 tests, part of the run below. They cover loading, empty, error, no permission, read without manage, the exact content sent to `check` and `create`, a stored version in use (the other changed keys stay), nothing or the same words (nothing sent), each of the 15 fault codes at its field, both dialogs, each refusal, and the focus after a fault and after a dialog.
- `pnpm test --project browser apps/admin`: `Test Files 14 passed (14)`, `Tests 163 passed (163)`. `pnpm test packages/i18n`: `Tests 9 passed (9)`.
- `node autobuild/steps/tab6-checks.mjs browser 15 e2e/admin/text-tests.spec.ts`: `1 passed`, `Browser time: 8 s in 1 tests (at most 15 s)`. Real API: opened from the navigation, both mails with their real words, a real fault for a link, `scanBoth` on the list and with the form open.
- `node autobuild/steps/tab6-checks.mjs phases`: typecheck, lint and check each `exit 0`.
- One full `pnpm verify`: exit 0 (below).

Verify: exit 0 in 2855 s

Browser time: 8 s added to the suite by the one new test (it took 2,060 to 2,105 s before, cap 2,100 s). What could give them back (an estimate, not measured; nothing of another track was changed): `e2e/admin/connectors.spec.ts` is one test that signs in the owner, opens `/tenants` and clicks a sidebar entry, the same start as this test. Joining the two would save one sign-in and one page load.

Pictures of the page (under `.tmp/tab6/pictures/`):
- light: `text-tests-list-light.png`, `text-tests-form-light.png` (with a refused link), `text-tests-start-light.png`
- dark (the pack `compact-dark-topbar`, the dark one of the platform): `text-tests-list-dark.png`, `text-tests-form-dark.png`, `text-tests-start-dark.png`
- phone width: `text-tests-phone-light.png`, `text-tests-phone-dark.png`
The list in them holds made-up rows answered in place of `experiments.list` (no test of texts can be made on this branch yet); the form and its fault are from the real API. The temporary script that took them was removed.

Settled details:
- New words are trimmed and a line break becomes a space, so a space at an end cannot be refused (docs/DECISIONS.md).
- The form "New test" is a part of the page, not a dialog; the list is rows that wrap, not a table (docs/DECISIONS.md).
- The counters repeat the server's lengths (subject 120, other texts 600); `texts.groups` does not answer them (docs/DECISIONS.md).
- A fault of the whole, or of a key the mail does not have, stands above the fields; a fault in another language than English names the language.
- A test that is not ended has "Stop", a draft also "Start"; both send the `rev` the staff member saw.

Rule 14: nothing generic in this step (a page from `@erp/ui` parts and our own API); no search, no new dependency.

Deviations: none from the brief. On this branch "Save as draft" with a good wording answers "The server refused this (code unknown_kind)." and keeps what was typed, as the brief expects until TAB6S09b.

Skipped: none.
