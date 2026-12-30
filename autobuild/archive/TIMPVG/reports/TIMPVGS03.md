STATUS: DONE

# TIMPVGS03 · The made-up Google Contacts

The drafts in the working tree were completed: `fixedFields` on both objects; `row` of `edit` now takes out an `id` or
`displayName` that is gone (before it left an `undefined` member), with a test for gone and for null; a test that the rows
are the first list of objects of an answer (what `too-many-rows` repeats); `formattedType` added to `freeText` (text Google
sends). Files: `packages/server/test/intake/sources/fakes/google-contacts.ts`,
`packages/server/test/intake/sources/google-contacts-fake.test.ts`. `fakes/google.ts` needed no addition.

Verify: exit 0 in 2171 s

## Done when

1. The test shows each rule under "Answers", each person, `change`, both `expire...`, the three `edit`s (`row` also without
   an `id`), `asked`, `fixedFields` on both objects.
   `pnpm exec vitest run packages/server/test/intake/sources/google-contacts-fake.test.ts`: 36 passed after the last change.
2. Every column of TIMPVGS08 is written in at least one row, expected cells typed by hand: test "names what a complete read
   gives, with a cell in every column" (passed); the column list was compared with the table in TIMPVGS08 (36 columns of
   `contacts`, 5 of `contact_groups`).
3. Describes `answers` (8 passed), `people` (11), `groups` (3), `world` (7), `edit` (6), `asked` (1), none failed, skipped or
   todo (read from `.tmp/google-verify-TIMPVGS03.json`).
4. Type check of the test file, `pnpm exec tsc --noEmit -p .tmp/google-ts-TIMPVGS03.json`: exit 0.
5. Three phases: `--only typecheck` exit 0, `--only lint` exit 0, `--only check` exit 0 ("verify: ok").
6. Full `pnpm verify`, once, last, in the background, nothing beside it: exit 0 in 2171 s. Copy in
   `.tmp/google-verify-TIMPVGS03.json`: success true, 73086 tests, 73035 passed, 0 failed, 51 skipped (none of them in this
   step's test file), 0 todo.

Existing code (rule 14): nothing searched or added; the fake is test code for this product's kit and reuses `fakes/google.ts`.

Decisions: three `TIMPVGS03` lines at the end of `docs/DECISIONS.md` (from the draft; still true).

Deviations: none.

Skipped: none. The kit's cases were not run against the fake (out of scope).
