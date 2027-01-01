STATUS: DONE

# TBLK2S04 · listView and oneView, with the views of people

Two makers (`packages/server/src/module-views/{list,one}.ts`) and five views: `members.all`, `members.invitations`, `members.seats`, `roles.all`, `people.all`.

## Done when

1. **list.test.ts and twins.test.ts**: `pnpm test packages/server/test/module-views`: `Test Files 5 passed (5)`, `Tests 170 passed (170)`.
   - **Rows**: 0, 1, 25, 26, 499, 500 and 501, each paged to its end both ways.
   - **Sort and filter**: sort by each of the ten sortable types (and 60 random pairs), filter by each of the thirteen types used.
   - **Text order**: Swedish, German, Arabic and Greek names beside `array_agg(… order by n collate "und-x-icu")` of PostgreSQL. The collator's locale is `en`. A child process with `LC_ALL=sv_SE.UTF-8`, whose own order is `a z å ö`, gives the same locale and order as here: `a å ö z`.
   - **Rows that go**: for the default sort, a named sort, `order` and the id alone, the cursor's own row and one before it are taken away after every page. No row comes twice and none of the others is missing.
   - Also a hidden default sort, no way of ordering, a wrong name in `can`, and the log line once an hour for each view.
2. **twins.test.ts for the five views**: 300 rounds, seed 6023. Each of 11 people asks for each view at least once: admin, a role with `manageMembers` alone, a member without it, support sessions for both kinds, and one person who is admin in one workspace and has no grant in the other. A quarter of the rounds are previews; three languages.
   - The big workspace has over 100 members, with names in four scripts.
   - Apart from the rounds: `people.all` at its limits, somebody removed a moment ago, nobody signed in, and previews as other roles with a changed draft.
3. **`members.list` gives the same bytes.** Its tests are unchanged and pass: `pnpm test` of the four procedure files, `config.test.ts` and `scim`: `Test Files 15 passed (15)`, `Tests 193 passed (193)`. A throwaway test, since deleted, compared the raw answer with the old handler's body on 110 members and 4 invitations: equal.
4. **The suites of S01 and the checks of S03**
   - `pnpm test packages/api-contract packages/module-registry tools/modules packages/server/test/billing-stage packages/server/test/assistant packages/i18n packages/permissions`: `Test Files 115 passed (115)`, `Tests 23597 passed (23597)`.
   - The three `isolation/procedures*.test.ts`: `Test Files 3 passed (3)`, `Tests 1318 passed (1318)`.
   - `module-catalogue ok: 6 names for client, 0 names for staff, as declared`; `assistant-actions ok: 352 procedures have a row`; `pnpm check:contract` and `pnpm check:imports` exit 0.
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final code. Lint has the 61 warnings and 45 infos it had. `pnpm verify` was not run, as the brief says.

**Wider run.** 172 test files found by a search for users of what changed: 6,542 tests, all passed. After it only comments, one line of the architecture document and `list.test.ts` with its child script changed.

**Faults put in by hand**, ten, each found by list.test.ts and taken out again: second sort key ignored, no value first downwards, a cursor taken by a `whole` view, a hidden default sort refused, hidden values given to `order`, more than 500 rows looked at, the kinds of an own cursor not checked, `'und'`, ties by code units, errors of the sign-in library not mapped. The code-unit fault was missed at first; two names were added to the test for it.

## What the views leave out

- **The role ids** of members and invitations. `roles` is one text of names, so the form for a member's roles (TBLK7) has to add what it needs.
- **`roles.all`** has no other language of a name than the caller's.
- `members.*` and `people.all` leave out nothing else of their twins.

## For the next steps

- **S05, S06**: `rowsHandler` also gives `load` the member `asked` (the limit and cursor as sent). `rowAnswers` and `refusing` in `handler.ts` serve a new maker. `plans.all` can order by a value that is no column: a row of `load` may hold more than a `ViewRow`, for `order` alone.
- **Each new view of class `read`** needs three things the brief does not list: a title in `packages/server/src/assistant/locales/en.json`, the same one under `assistant.actions` in `packages/i18n/locales/en.json`, and a line in `EMPTY` of `packages/server/test/assistant/grounds.test.ts` (`hidden` is an empty list).
- **S10**: every page of `members.all` reads all members again, as its twin does. Not measured here.

## Deviations:

- **`members.seats` answers `limit: null`** where there is no limit; the brief says "absent". In a view an absent column means "hidden from you", and the twin gives null.
- **`load` gets a third argument**, the limit the caller named. Without it `people.all` could not tell "none named" (10 people) from 25.
- **Two ways of ordering in one view are an error at start**, not only none.
- **Not only a move in `members.ts`**: the roles are now read for all members at once. `getRoleIdsByUser` (`@erp/permissions/server`) is the query `portal-links.ts` had for itself; that file calls it too.
- **`mapped` of `members.ts`** moved to `packages/server/src/auth/refusals.ts`, and every maker runs in it, `sqlView` too.
- **`people.all` trims** its text and each id, because `f.text` does, and refuses a text with a line break and an id of over 200 characters. `people.list` takes those as they are. Nobody gets more by it than `people.list` gives for the trimmed question.
- **A preview needs nothing special in `roles.all`**: `config.resolved` gives the published roles there too (configuration.md 8.3).
- **Files outside "Owns"**, beside the places of a view: `query.ts` (option `ownOrder`), `handler.ts`, `text-order.ts` (new), the assistant's titles and `grounds.test.ts`, the list in the test of i18n, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`.

NOT FROM BLOCKS: none; the step has no screen.

Searched and used (rule 14): nothing here is a generic format or protocol, so no search was made. `Intl.Collator`, the cursor and filter of `@erp/records` and `takeHourlySlot` are reused.

Skipped: none.
