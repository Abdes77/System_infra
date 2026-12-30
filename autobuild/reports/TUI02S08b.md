STATUS: DONE

# TUI02S08b: A refusal is said where it comes from: roles, versions, members, export and PDF

Verify: GitHub

Drafted in a separate worktree, reviewed early, then joined with TUI02S08a and main c504fa1d67 (`TUI02-merge-c504fa1d6.md`) in the main tree, where everything below was run on the joined code. The session starts the whole verify.

## Done when

- **`pnpm test packages/builder packages/blocks/test/list packages/runtime apps/client/test/members-refusals.test.tsx apps/client/test/page-data-chunks.test.tsx` passes; no sentence shows a path, a code or an id.** Run with packages/i18n, packages/config and members-roles: `342 passed (342)` files, `8442 passed (8442)`; builder, i18n and tools/bundle once more at the end: `3445 passed (3445)`. The sentences about roles are tested against paths, codes and ids; what keeps main's line stands in "Review items".
- **Cases: one role, several, a removed one, `last_admin`, an unknown code, emptied by the next success, kept by a reload.** `packages/builder/test/roles-editor/refusals.test.tsx`; also a published version that cannot be asked, and a person without the role editor.
- **The same on rollback.** `packages/builder/test/versions/versions.test.tsx`, "a rollback the server refuses for roles".
- **The PDF with allow false, a condition that admits and one that does not, `opaque`, absent.** `packages/runtime/test/print-refused.test.tsx`.
- **`pnpm test:e2e ...` with the pictures `role-refusal`, `member-roles-refusal`.** All six specs passed at the first run (together with those of TUI02S08a: `21 passed`). Then the case of the lesser admin was made to prove the server's part: each of the three attempts has to be answered 422 `VALIDATION` with exactly `exceeds_own_rights` at that role, and the version in force stays the same; `access-rules.spec.ts` again: `5 passed`. Both pictures looked at in both widths: the sentence stands under its checkbox and at the head of its role, and wraps on the phone.
- **`pnpm bundle:report` and `tui02-checks.mjs shell 1.5`.** `shell 340.82 kB, at most 342.25 (main 340.75 + 1.5)`. The chunk of `print/printPage.ts` is among those loaded on demand and not in the first load.
- **Typecheck, lint, check.** `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0. `pnpm i18n:test-language` changes nothing.

Browser seconds: access-rules.spec.ts 34 s (5 tests), a11y/access.spec.ts 48 s (5), members.spec.ts 59 s (2), builder-roles.spec.ts 42 s (1), extras/pdf.spec.ts 7 s (3), extras/csv.spec.ts 23 s (4)

First load: 340.48 kB before this step (2b1bdfb15e), 340.68 kB with it (fe1428e887), three builds each: 0.2 kB, the check before the PDF, over the 0.1 kB the design file aims at and within the allowance. With main c504fa1d67 (340.75 kB by itself) and the additions below 340.82 kB, at most 342.25.

Changed tests: `versions.test.tsx`, "names the feature key of a refusal, so whoever may switch it knows which": it held main's line with path, code and key, and now holds the new sentence, which names the feature, word for word. Other existing files only got additions; in `e2e/access-rules.spec.ts` the test of TUI02S08a goes on with the export and the PDF of the same member.

NOT FROM BLOCKS: members page: coded before the rule, only its refusals change here
NOT FROM BLOCKS: role editor: it edits roles and their conditions, which part 60 keeps as code
NOT FROM BLOCKS: version history: a part of the builder, whose editors part 60 keeps as code

## Addition: two low findings of the review of the merge 5656e4d24a

Both in `packages/builder/src/schema-editor/FieldForm.tsx`, tested in `field-tags.test.tsx`; both tests fail with the file as it was.
1. The form that adds a field has no heading: after a refusal with the key taken meanwhile the focus goes to the key, which is marked as wrong, else to the form itself (`tabIndex` -1).
2. The focus is given back once. The sentence stays until the next try, but a later save takes the focus from nobody.

## Added in the main tree (lows of the early review)

1. `refusals.ts`: a missing key at an object nobody can name (a rollback brings it back) is said without path, code or id, with the feature in words: "It needs the feature “Rules by unit, colleague or link”." or "“Tags and rules by tag”". The sentence says "a role or a field": both keys govern parts of both, and the refusal tells only the id.
2. `Builder.tsx`: while the published version is asked for the name of a removed role the head says "This was refused. The reason follows in a moment."
3. `packages/jobs/test/{sleep-others,sleep}.test.ts`: three cases wait for the touch of their first write (`TUI02-M4-1` in `autobuild/FINDINGS.md`), which was the red of the whole run of TUI02S07b. Test isolation only; both files: `33 passed`.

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
- Main's line with path and id stays for what is no role (the brief wants it), and for a removed role when `config.resolved` gives no answer.
- The table of the members page shows the id of a role that is no longer in the configuration (`roleName`); that is main's and outside the dialog and the form.
- `sales@nordic.test` gets another role in `access-rules.spec.ts` before its first request. No other browser test uses this member; one that does later has to come more than 30 s after it.

Skipped: none.
