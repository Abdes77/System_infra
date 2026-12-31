STATUS: DONE

# TIMPVMS05: the source `microsoft_contacts`, the first, whole read

Before the step: `registry.test.ts` was there, and `pipedrive.test.ts` no longer expects Pipedrive to be the only source (`toContain`).

Built `packages/server/src/intake/sources/microsoft_contacts.ts` and `packages/server/test/intake/sources/microsoft-contacts.test.ts`; added its line in `index.ts` and its key in `registry.test.ts` (1 0).

## Done when

`pg_ctlcluster 16 main start`, `node tools/db/ensure.mjs`: `db ok`.

`pnpm exec vitest run packages/server/test/intake/sources/microsoft-contacts.test.ts --reporter=json`: success, 95 passed, 0 failed, 0 pending, 0 todo.

- `kit cases`: 37 passed (all of `SOURCE_CASES` and `EXTRA_CASES` but `mark`, `expired-mark`, `deleted`).
- `PEOPLE_SELECT.split(',')` equals `PEOPLE_MEMBERS`: describe `members`, 1 passed.
- Own tests: `objects` 7, `folder tree` 13, `moved` 2, `sizes` 10, `lists of folders` 4, `empty answers` 4, `groups` 7, `hostile answers` 10, all passed.
- `pnpm exec vitest run packages/server/test/intake/sources packages/server/test/connectors`: 29 files, 1304 tests passed.
- `pnpm exec tsc --noEmit -p .tmp/ms-ts-TIMPVMS05.json` (the step's test file): exit 0, no output.
- `node tools/verify.mjs --only typecheck` and `--only lint`, side by side: exit 0 (`pnpm typecheck ok`, `pnpm lint ok`).
- `node tools/verify.mjs --only check`: exit 0, `pnpm check ok in 92.8 s`.
- No full `pnpm verify`, as the gate note says.

## Changes outside the new files

Part changes: `isId` of `microsoft-contacts-parts.ts` is now exported (no change of behaviour); the source uses it for the ids of groups and of the early row. Test: `hostile answers`, "... for an id of a folder or a group is bad_answer".

Connector changes: none. Fake changes: none. No fault found in the files of track TIMPV1.

## Deviations

- Every notice names its object (`contacts`, or `contact_groups` also for `groups_not_given`); the brief names code and count only (docs/DECISIONS.md).
- With 201 folders, and with very long tokens, the last page also carries `changes_not_kept`: the tokens of 200 folders do not fit in the cursor. This follows the brief's rule; the test expects both notices.
- The limit of 64,000,000 characters cannot be reached through the gate (an answer has at most 4 MiB), so its test asks the source directly with a made-up `ctx`.

## For TIMPVMS06

- `settle(rows)` takes the rows reported as removed and those that are not whole; it answers `bad_answer`. It is called in `defaultPage` and `folderPeople`.
- `readContacts` answers `cursor_expired` for `since.mark`; `peoplePage` sends `skip_token` only, and `delta_token` is not sent yet.

## Existing code (rule 14)

Nothing searched: platform-specific code over our own connector and parts. Reused `isoTime`, the parts of TIMPVMS04 and the kit.

## Skipped

None. No screen (rule 16): nothing new for `UI_DEFERRED.md`.
