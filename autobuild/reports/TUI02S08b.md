STATUS: DRAFT

# TUI02S08b: A refusal is said where it comes from: roles, versions, members, export and PDF

Verify: GitHub

Drafted in a separate worktree on dbd83f89c7 (the draft of TUI02S08a) beside a running verify: single test files and folders, biome and the type check of four packages were run, nothing else. What is open stands under "To run in the main tree". Nothing was committed or pushed.

## Done when

- **`pnpm test packages/builder packages/blocks/test/list packages/runtime apps/client/test/members-refusals.test.tsx apps/client/test/page-data-chunks.test.tsx` passes; no sentence shows a path, a code or an id.** Open as a whole. Run, one worker: `packages/builder/test/roles-editor`: `475 passed`, and after one more test there `refusals`, `roles-editor` and `unfinished`: `113 passed`; `test/{store,versions,access}` and `packages/i18n/test/i18n.test.ts`: `68 passed`; `test/{schema-editor,assist}`: `496 passed`; `packages/runtime/test/render`, `print-refused`, `print/export-pdf`, `packages/blocks/test/list/csv`, `test/calendar/print`, `members-refusals`, `members-roles`: `200 passed`; `page-data-chunks`: passed. The sentences about roles are tested against paths, codes and ids; two cases outside them keep main's line, see "Review items".
- **Cases: one role, several, a removed one, `last_admin`, an unknown code, emptied by the next success, kept by a reload.** `packages/builder/test/roles-editor/refusals.test.tsx`; also a published version that cannot be asked, and a person without the role editor.
- **The same on rollback.** `packages/builder/test/versions/versions.test.tsx`, "a rollback the server refuses for roles".
- **The PDF with allow false, a condition that admits and one that does not, `opaque`, absent.** `packages/runtime/test/print-refused.test.tsx`.
- **`pnpm test:e2e ...` with the pictures `role-refusal`, `member-roles-refusal`.** Open: the cases are written and were never run.
- **`pnpm bundle:report` and `tui02-checks.mjs shell 1.5`.** Open. `OpenPageProvider.tsx` still loads `print/printPage.ts` with `import()` only; it compares the message `export_refused` as text, so that nothing of the file is imported.
- **Typecheck, lint, check.** `tsc --noEmit` in `packages/builder`, `packages/blocks`, `packages/runtime` and `apps/client`: ok. Biome on the changed files: ok. `pnpm check`: open.

Browser seconds: open, not measured yet

First load: open, not measured yet (before: 340.49 kB by the design file, not read again here; TUI02S08a was not measured either)

Changed tests: none. Existing files only got additions; in `e2e/access-rules.spec.ts` the test of TUI02S08a goes on with the export and the PDF of the same member.

NOT FROM BLOCKS: members page: coded before the rule, only its refusals change here
NOT FROM BLOCKS: role editor: it edits roles and their conditions, which part 60 keeps as code
NOT FROM BLOCKS: version history: a part of the builder, whose editors part 60 keeps as code

## Addition: two low findings of the review of the merge 5656e4d24a

Both in `packages/builder/src/schema-editor/FieldForm.tsx`, tested in `field-tags.test.tsx`; both tests fail with the file as it was.
1. The form that adds a field has no heading: after a refusal with the key taken meanwhile the focus goes to the key, which is marked as wrong, else to the form itself (`tabIndex` -1).
2. The focus is given back once. The sentence stays until the next try, but a later save takes the focus from nobody.

## To run in the main tree

1. `pnpm test packages/builder packages/blocks/test/list packages/runtime packages/i18n apps/client/test/members-refusals.test.tsx apps/client/test/members-roles.test.tsx apps/client/test/page-data-chunks.test.tsx`
2. `PICTURES_DIR=autobuild/reports/TUI02-screens PLAYWRIGHT_JSON_OUTPUT_NAME=.tmp/e2e.json pnpm test:e2e --reporter=list,json e2e/access-rules.spec.ts e2e/a11y/access.spec.ts e2e/members.spec.ts e2e/builder-roles.spec.ts e2e/extras/pdf.spec.ts e2e/extras/csv.spec.ts`; look at `role-refusal` and `member-roles-refusal` at both widths, put the pictures of earlier steps back to their committed content, fill in `Browser seconds:`
3. `pnpm bundle:report`, then `node autobuild/steps/tui02-checks.mjs shell 1.5`; fill in `First load:`
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
5. Then set line 1 to `STATUS: DONE`

## Choices (in `docs/DECISIONS.md`)

Seven lines beginning TUI02S08b.

Deviations:
- Outside "Owns": `packages/builder/src/context.tsx` got `roleId`, `setRoleId` and `refusedRoles`, because the head of the builder opens a role and the role editor shows its mark; `FieldForm.tsx` and its test for the addition above; `docs/DECISIONS.md`.
- `DraftStore` also got `errorOfRefused`: it tells whether `error` is the word for `refused`, so that the builder leaves out the path of a role it names itself and still shows any other problem.
- The PDF button of a calendar: the brief withholds it by the page's own record, which a page with only a calendar does not have. It goes when every type the page reads refuses exporting.
- `problemOf` of the members page has the three codes too, so the removal of a member says them as well.
- The accessibility cases answer the refusal in the browser (`page.route`), so that no member's roles change there; the real refusals are in `access-rules.spec.ts`.
- Rule 14: no search outside; platform code only, no dependency added.

Review items:
- Main's line with path and id stays for what is no role (the brief wants it), for a missing key at an object nobody here can name (`versions.test.tsx` holds it), and for a removed role when `config.resolved` gives no answer.
- The table of the members page shows the id of a role that is no longer in the configuration (`roleName`); that is main's and outside the dialog and the form.
- `sales@nordic.test` gets another role in `access-rules.spec.ts` before its first request. No other browser test uses this member; one that does later has to come more than 30 s after it.

Skipped: none.
