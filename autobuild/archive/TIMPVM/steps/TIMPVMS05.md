# TIMPVMS05 · The source `microsoft_contacts`: the first, whole read

**Before the step starts** the orchestrator has merged TIMPV1's head that holds packages/server/test/intake/sources/registry.test.ts (the exact list of the keys of `intakeSources()`) and in which
pipedrive.test.ts no longer says that Pipedrive is the only source. If that file is missing, or pipedrive.test.ts still expects `[pipedrive]`, report exactly that and change neither.

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check of the step's test file, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`. The repository's typecheck does not cover test files, so run the gate's `tsc` line for yours too.
The gate also runs all tests of packages/server/test/intake/sources and packages/server/test/connectors.
No full `pnpm verify` in this step: the run at the end of TIMPVMS06 covers it (docs/DECISIONS.md, the track's section).
**Reviewer.** Rerun only what your own change touches: no change, no run; otherwise the step's test, the type check and the phases.

## Outcome

A person's Outlook contacts, in all their folders, and their contact groups are read whole as two tables of text cells, stopped and resumed at any page. Reading by changes and looking up single people is TIMPVMS06.

## Read

- **From TIMPVMS04, as built.** Read lines 20 to 40 of autobuild/reports/TIMPVMS04.md and "For TIMPVMS05 and TIMPVMS06" of autobuild/reports/TIMPVMS04.review.md: change a place only by spreading it (its extra member `w` is the walk's own); `markOf` gives a value, turned into text by the caller, and `'none' in mark` means `changes_not_kept`; `queue` drops what is no id without a word, so check the ids first (`bad_answer`)
- autobuild/SPEC.md Q40.257, Q40.258, Q40.260, Q40.261; docs/design/part-40-sources-review.md section 1 (V1, V3, V6, V7, V8, V9, V11)
- packages/server/src/intake/sources/define.ts, microsoft-contacts-parts.ts, and run.ts lines 200 to 230 (codes) and 600 to 655 (what a page is checked for); pipedrive.ts lines 200 to 290 (`ask`, `notTooMany`, `askByStart`) as the pattern
- packages/server/src/connectors/types/microsoft.ts; packages/server/test/intake/sources/fakes/microsoft.ts
- packages/server/test/intake/sources/kit.ts lines 78 to 185 and 2183 to the end, and otherwise only the case that fails; pipedrive.test.ts lines 1 to 190 for the form of own tests

## Owns

- packages/server/src/intake/sources/microsoft_contacts.ts (new); its import line in packages/server/src/intake/sources/index.ts
- packages/server/test/intake/sources/microsoft-contacts.test.ts (new); `- TIMPVMS05:` lines in docs/DECISIONS.md
- one added line, our key, in packages/server/test/intake/sources/registry.test.ts, in the same step as the line of index.ts; the gate counts `1 0`
- repairs in microsoft-contacts-parts.ts (`Part changes:`), connectors/types/microsoft.ts (`Connector changes:`) and the fake (`Fake changes:`), each with a test and a line in the report

## Do not change

Every other file of track TIMPV1 (kit, cases, runner, cells, pipedrive.test.ts). A fault there goes into the report, with file and line.

## Interfaces

`defineIntakeSource`: key `microsoft_contacts`, feature `intake.microsoft_contacts`, connector `microsoft_contacts`, kind `address_book`, no params, operations `import_home`, `import_page`, `import_person`, `import_folders`, `import_folder`, `import_groups`, `import_group`, `import_account`.
Pace: `maxCalls` 2, always one after the other (Microsoft allows 4 at once in a mailbox, other programs use it too), `timeoutMs` 6,000 (the two together may take 12,000), `minIntervalMs` 100 (10,000 requests in 10 minutes are allowed; this makes at most 6,000), `pageSize` 100. No header is known that says how much is left, so no `waitMs`: a comment and a decisions line.
No `pipelines`, `users` or `files`. No state in the module.

**`account`**: `import_account`: `id`, label `mail`, else `userPrincipalName`, else `displayName`. A refusal passes its code on (a 403 is `not_allowed`); an answer without a usable `id` is `bad_answer`. Never `{ id: null }`: that would switch off the check that two mailboxes are not mixed.

**`objects`**: one page, one call of `import_groups`. `contacts`, label `Contacts`, `idField` `id`, `count` null, `changes` `mark`; `contact_groups`, label `Distribution lists`, `idField` `id`, `count` null, `changes` `full`.
If that call ends with `refused`, `not_allowed` or `not_found`, `contact_groups` is left out with the notice `groups_not_given`, count 1 (the feature is new, and personal accounts may lack it); any other failure is the answer. The lists other than rows have no way to hand on a wait (`Paged` has no `waitMs`): a known limit, a decisions line.
**`fields`**: `PEOPLE_FIELDS` or `GROUP_FIELDS`, no call. Another key is `not_found`, and a cursor to `objects` or `fields` `cursor_expired`, without a request.

### Reading `contacts`

Each page is one step of the place in microsoft-contacts-parts.ts, `next(place, false, stop)`, and at most two calls. A page that is a list of folders has no rows.

1. **The default folder first**: the kit and people want rows at once. The first page asks `import_home`, which gives `home` (`learnHome`), then `import_page` with `folder` = `home`. If `home` stays `null` (no person there, or no usable id), `import_page` goes without `folder`, to `/me/contacts/delta`, and `me` is `true`: that address stands
   in Microsoft's metadata, not in its guide, so it is only the way out; `home` may still be learned from its rows, and the later pages stay at the address the token came from
2. **Then the walk**: the top list, the children of `home` if it is known, of every folder found, breadth first, and while `home` is unknown of the folders in `up`. `addFolders` decides what is new; `cut` above 0 is the notice `too_many_folders` with that count, and the walk ends there (`stop`).
   A folder of `up` that answers 400, 403 or 404 is passed over without a word: it is our guess. When the walk ends and `home` is still `null`: the notice `default_folder_unknown`, count 1, for its subfolders may be missing
3. **Then the people of each folder**, by `import_page` with `folder`. If the page has rows, `import_folder` gives the folder's name for all of them; without rows it is not asked. So the name is the one at that moment, also of a renamed folder, and two folders of one name differ by `parentFolderId`

- The size sent is `q.size`; it may change from page to page, since it goes in a header and not in the token
- `delta` of a folder's last page is kept in the place; the last page of all gives `markOf`. Whenever tokens were dropped or a folder ended without one, the notice `changes_not_kept`, count 1, once, on the last page
- **Lists of folders and groups**: a next place that is a number is asked for one row early, and that row must be the last id of the page before: else `cursor_expired` (V9); it is not handed on, and the place must grow. A next place that is a text goes back as it is. More than 1,000 rows in any answer is `bad_answer` before a row is looked at
- **An empty 204 or 304** (`empty` of the operation), by its place. The first request of a list, without a token or number: the list has no rows and is over (the kit's case `empty-body`); a folder has no token then, so `changes_not_kept`. A request with `skip_token` or `skip`: `bad_answer`, for the rest of the list would be lost without a word; looked at before the check of the early row.
  A request with `delta_token`: TIMPVMS06
- The skip token just used coming back as the next one is `bad_answer`; a delta token that comes back is not looked at. The tokens go nowhere but into `skip_token` and `delta_token`
- An id twice as a row on one page keeps the last. Rows with `@removed` (an own member that is an object, any reason) and rows that are not whole (`isWhole`) need a lookup: one function `settle` takes them, and until TIMPVMS06 it answers `bad_answer`
- `changedAt` is `isoTime(lastModifiedDateTime)`. The notice `internal_address`, object `contacts`, column `email`: the rows of the page with `hasInternalAddress`
- The cells of a page may have at most 64,000,000 characters together, else `too_large`
- `since` with a mark: `cursor_expired` without a request, until TIMPVMS06. `since` without a mark reads everything

**A contact that moves during this read**, for the head of the file: from a folder already read into one still to come, it is a row twice, the later one right; from one still to come into one already read, it is missing now and comes with the next read of changes, whose token is older than the move.

**Refusals.** A call with a token or a number of ours that ends in any 4xx but 401, 403, 408 and 429 (so 400, 404, 410) is `cursor_expired`. Without one: 404 for a folder of the list (its children, its people, its name) is the notice `folder_gone`, count 1, and the read goes on without the rows of that page; its token becomes `false`, so the mark leaves it out.
404 for `import_home`, the default folder, its children or the top list is `not_found` (a mailbox that is not in the cloud answers so). All else keeps the code of `ctx.call`.

### `contact_groups`

A page of the list gives ids and no rows, then each group is one page with one row by `import_group`; the id is the one in the answer. Ids of the list that are no ids: `bad_answer`. A group that is 404 by now: no row and the notice `group_gone`, count 1. An own member `members@odata.nextLink`: the notice `members_cut`, count 1. A group without
`members`: the cell `null`.

### Own tests

Each a describe of that name, with `microsoftWorld(...)`:

- `objects`: groups refused with 400, 403, 404 and 503; `account` with 403, and without an id
- `folder tree`: the default folder listed and not, three levels, a loop, 201 folders, a folder that goes between two pages, two folders of one name, one renamed between two pages. `emptyDefault()`: 105 rows (45, 12, 0, 30 and 18) and one `default_folder_unknown` with `defaultListed` true and with it false; with `defaultListed` false and `root: 'gone'` 87 rows (`Privat` cannot be found) and the same notice
- `moved`: both directions during the read, as said above
- `sizes`: 100, 7, 1; changed in the middle; a folder without a token; tokens too long to keep
- `lists of folders`: 150 folders by `$skip` and by `$skiptoken`, one removed between two pages
- `empty answers`: a 204 at the first request and at one with a token or number, for people, folders and groups
- `groups`: gone meanwhile, cut members, over 100
- `hostile answers`: links to other hosts, ids with slashes, wrong kinds

## Done when

- describe `kit cases`: `prepareKit()` once, then one test per entry of `[...SOURCE_CASES, ...EXTRA_CASES]` but `mark`, `expired-mark` and `deleted`, titled `[<id>] <expects>` and calling `runCase(id, microsoftContacts, microsoftFake)`; TIMPVMS06 puts `sourceCases` in its place
- `PEOPLE_SELECT.split(',')` equals `PEOPLE_MEMBERS`
- every describe of "Own tests" is there and passes
- the type check, the three phases and all tests of the two folders pass

## Out of scope

Reading by changes, lookups, KIMP20 to KIMP22 (TIMPVMS06). Photos, shared folders of colleagues, the directory, colours of categories, matching duplicates, what becomes a person or a firm.
