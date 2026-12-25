# TAB6S09a · The staff page "Tests of texts"

## Outcome

A staff member can see the words of a mail as they are sent now, write another wording beside them, see at once what is not allowed in it and why, make a test of it, and see, start and stop the tests of texts. docs/REQUIREMENTS.md section 23: "Every screen … of a new part is built with its feature." This is the one screen that is TAB6's own; a test's report, the limits and the AI's proposals belong to other tracks.

## Read

- autobuild/steps/TAB6-common.md
- autobuild/RULES.md, builder rule 16; autobuild/designs/vanyre/BRIEF.md section 2, and of `mockups` DesignAdmin (the staff app) and BlockForm (the form); the reviewer compares with the others
- apps/admin/src/{router.tsx,api.ts,views/shell.tsx}; apps/admin/src/routes/plans/{page.tsx,queries.ts} (a list with a detail, its loading, empty, error and refusal states, a change with its answer); apps/admin/src/routes/operations/toast.tsx
- apps/admin/test/page-data.test.tsx (how the router is rendered with a fake API); e2e/admin/connectors.spec.ts, e2e/admin/helpers.ts, e2e/a11y/scan.ts
- packages/api-contract-admin/src/contract.ts, the group `experiments` with `texts` (TAB6S05a)
- packages/i18n/locales/en.json, `admin.connectorsPage` (form of the texts) and how ar-XB.json is made (docs/HOWTO.md, search "ar-XB")

## Owns

- apps/admin/src/routes/text-tests/** (new); added lines in apps/admin/src/router.tsx; **one menu entry** in apps/admin/src/views/shell.tsx and nothing else there (the shared shell belongs to TUI01; TUI08 and TUI19 add lines to the same file on their branches, so a conflict of added lines is expected at the merge: write the entry on lines of its own); packages/i18n/locales/{en,ar-XB}.json (`admin.textTests`)
- apps/admin/test/text-tests.test.tsx, e2e/admin/text-tests.spec.ts (new)

## What the page does

- `/text-tests`, in the navigation as "Tests of texts" for whoever has `experiments.read`; without it the page says so and asks nothing. Data is loaded before the page shows, as the other pages do.
- **The list**: `experiments.list({ kind: 'text' })`: name, mail, state in plain words, started, ended with its outcome; more with `nextCursor`. Empty: one sentence and the button "New test".
- **New test** (needs `experiments.manage`): choose the mail (`experiments.texts.groups`; its plain name from the catalog, `admin.textTests.groups.*`). Each of the six parts shows its words in use and a field for the new ones, with the marks that must stay named beside it ("Keep {{workspace}}") and a counter. An empty field means: stays as it is. Name of the test: prefilled with mail and date.
- **Save as draft**: `experiments.texts.check({ group, texts })`. `texts` starts from `inUse.content.texts`, and each filled field replaces the whole map of its key by `{ en: <the words> }`. So an empty field keeps the words **in use**, also when they are not the built-in ones (a key that a version does not name goes back to the built-in text). A field whose words equal those in use counts as empty; while no field is filled the button is off. Faults stand at their field in plain words (one catalog text per code), the first one gets the focus. Without faults: `experiments.create({ kind: 'text', subject: group, name, versions: [inUse, version], shares: { a: 5000, b: 5000 }, minDays: 14, maxDays: 90 })`. `inUse` and `version` go through as they were answered.
- **Start** and **Stop** on a row, by state. Start: `experiments.start({ testId, rev })` after a dialog that says in one sentence what happens ("Half of the companies get the new wording until one is shown to be better."). Stop asks for the reason (3 to 500 characters). A refusal is said in plain words by its `reason`: `no_guard`, `switched_off`, `changed_since` (with "load again"), `subject_busy`, `text_words_never` and any other code with a general sentence that names the code.
- Built from `@erp/ui` and the design tokens; nothing is invented for this page. Works at phone width (the two columns become one), by keyboard and with a screen reader, in the test language ar-XB, in light and dark. Logical directions only. The words of a mail are shown as text, never as HTML.
- On `main` the kind `text` is not registered yet: `experiments.create` answers `VALIDATION` `unknown_kind`. That is expected; the whole way in the browser comes with TAB6S09b.

## Done when

- `pnpm test --project browser apps/admin/test/text-tests.test.tsx` passes with a fake API: loading, empty, error, no permission, read without manage; the content sent to `check` and `create`, exactly; a group whose words in use are a stored version: one field filled, and the content sent to `check` still holds its other changed keys; no field filled, or only the same words: nothing is sent; each fault code at its field; both dialogs; each refusal; the focus after a fault, after closing a dialog
- `pnpm test:e2e e2e/admin/text-tests.spec.ts` passes with the real API: owner opens the page from the navigation, chooses each mail, sees its real words, gets a real fault for a link, and `scanBoth` finds nothing, with the form open too. **One test, at most 15 seconds**, measured by `node autobuild/steps/tab6-checks.mjs browser 15 e2e/admin/text-tests.spec.ts`: the suite took 2,060 to 2,105 s against its cap of 2,100 s. Say in the report, line `Browser time:`, the seconds added and what in the suite could give them back (look for one wait or sign-in in e2e/admin that a neighbour already does; change no test of another track)
- `pnpm test --project browser apps/admin` and `pnpm test packages/i18n` pass
- `node autobuild/steps/tab6-checks.mjs phases` exits 0; one full `pnpm verify` ends with exit 0 (TAB6-common.md)
- the report names the pictures of the page it made (light, dark, phone width) under `.tmp/`, for the page of pictures the owner is shown, and has `Verify:`, `Browser time:` and `Settled details:`

## For the reviewer

Look at the pictures beside the mock-ups. Can a staff member who knows nothing of versions, refs and shares do this without help? Is every refusal of the API said in words, and is anything of the page lost when a call fails?

## Out of scope

- The report and forecast of a test, limits, modes, proposals; other languages than English in the form; `experiments.texts.goals` (TAB6S09b).
