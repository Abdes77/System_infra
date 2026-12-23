# TIMPVMS05 · The source `microsoft_contacts`

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check of the step's test file, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`. The repository's typecheck does not cover test files, so run the gate's `tsc` line for yours too.

When all of that passes, run the full `pnpm verify` **once, last, in the background, to its end**, with nothing beside it: 20 to
40 minutes here, so never stop it for its time. Then `cp .tmp/verify/vitest.json .tmp/ms-verify-TIMPVMS05.json` and
write `Verify: exit 0 in <s> s` at the start of a line of your report, only if that was its exit code. The gate reads the copy: the
whole suite, none failed, this step's tests in it (with it the test of TIMPVMS04). If only tests outside the track fail, by time or load, run
`pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, then `taskset -c 0-2 pnpm verify` (one CPU stays free), and name both runs. Raise no
limit and change no other test for it. Stop what you started.

**Reviewer.** Rerun only what your own change touches. No change: no run. A change only under `intake/sources` (src or test):
the step's tests and the three phases. A change to `connectors/types`, features.ts, the catalogs, contract.test.ts or
registry.test.ts: also a new full run, with a new copy and a new line in the step's report.

## Outcome

A person's Outlook contacts, in all their folders, and their contact groups are read as two tables of text cells, whole the first time and by changes after
that. The kit proves it (KIMP20 to KIMP22), against our own fake only.

## Read

- autobuild/SPEC.md Q40.257 to Q40.261; docs/design/part-40-sources-review.md section 1 (V1, V3, V6, V7, V8, V9, V11)
- packages/server/src/intake/sources/define.ts, microsoft-contacts-parts.ts, and run.ts lines 200 to 230 (codes) and from "readPage" on (what a page is checked for); pipedrive.ts lines 200 to 290 (`ask`, `notTooMany`, `askByStart`) as the pattern
- packages/server/src/connectors/types/microsoft.ts; packages/server/test/intake/sources/fakes/microsoft.ts
- packages/server/test/intake/sources/kit.ts lines 78 to 185 and 2240 to the end, and otherwise only the case that fails; pipedrive.test.ts for the form of own tests

## Owns

- packages/server/src/intake/sources/microsoft_contacts.ts (new); its import line in packages/server/src/intake/sources/index.ts
- packages/server/test/intake/sources/microsoft-contacts.test.ts (new); `- TIMPVMS05:` lines in docs/DECISIONS.md
- repairs in microsoft-contacts-parts.ts (`Part changes:`), connectors/types/microsoft.ts (`Connector changes:`) and the fake (`Fake changes:`), each with a test and a line in the report

## Do not change

Files of track TIMPV1 (kit, cases, runner, cells). A fault there goes into the report, with file and line.

## Interfaces

`defineIntakeSource`: key `microsoft_contacts`, feature `intake.microsoft_contacts`, connector `microsoft_contacts`, kind `address_book`, no params, operations `import_page`, `import_folders`, `import_groups`, `import_group`, `import_account`.
Pace: `maxCalls` 1 (Microsoft allows 4 at once in a mailbox, other programs use it too), `timeoutMs` 10,000, `minIntervalMs` 100 (10,000 requests in 10 minutes are allowed; this makes at most 6,000), `pageSize` 100. No header is known that says how much is left, so no `waitMs`: a comment and a decisions line.
No `pipelines`, `users` or `files`. No state in the module.

**`account`**: `import_account`: `id`, label `mail`, else `userPrincipalName`, else `displayName`; a 403 gives `{ id: null, label: null }`.

**`objects`**: one page, one call of `import_groups`. `contacts`, label `Contacts`, `idField` `id`, `count` null, `changes` `mark`; `contact_groups`, label `Distribution lists`, `idField` `id`, `count` null, `changes` `full`.
If that call ends with `refused`, `not_allowed` or `not_found`, `contact_groups` is left out with the notice `groups_not_given`, count 1 (the feature is new, and personal accounts may lack it); any other failure is the answer.
**`fields`**: `PEOPLE_FIELDS` or `GROUP_FIELDS`, no call. Another key is `not_found`, and a cursor to `objects` or `fields` `cursor_expired`, without a request.

### Reading

Each page is one call, and one step of the place in microsoft-contacts-parts.ts. A page that is a list of folders has no rows.

1. **The default folder first**, by `import_page` without `folder`: the pages of rows come first, and its id, `home`, is learned from the first row's `parentFolderId` (one that is not an id is `bad_answer`). With a mark `home` is known already
2. **Then the folders**: the top list, the children of `home` if it is known, then the children of every folder found, breadth first. `addFolders` decides what is new; `cut` above 0 is the notice `too_many_folders` with that count, and the walk ends there (`next` with `stop`)
3. **Then the people of each folder**, by `import_page` with `folder`, one after the other, with the folder's name in `folder`

- The size sent is `q.size`; it may change from page to page, since it goes in a header and not in the token
- `delta` of a folder's last page is kept in the place; the last page of all gives the mark. Whenever tokens were dropped or a folder ended without one (an empty 204), the notice `changes_not_kept`, count 1, once, on the last page
- **Lists of folders and groups**: a next place that is a number is asked for one row early, and that row must be the last id of the page before: else `cursor_expired` (V9); it is not handed on, and the place must grow. A next place that is a text goes back as it is. More than 1,000 rows in any answer is `bad_answer` before a row is looked at
- The token just used coming back as the next one is `bad_answer`. Both tokens a page gives go nowhere but into `skip_token` and `delta_token`
- `@removed` (any reason, an own member that is an object) puts the id in `deleted`; everything else is a row. On one page: an id that is row and removed is a row only; an id twice as a row keeps the last. Between pages nothing is remembered:
  a person moved from one folder to another comes as removed on one page and as a row on another, in either order, and **the caller lets the row win** (TIMPVW, Q40.340). Say so in the head of the file
- `changedAt` is `isoTime(lastModifiedDateTime)`. The notice `internal_address`, column `email`: the rows of the page with `hasInternalAddress`
- The cells of a page may have at most 64,000,000 characters together, else `too_large`

**Changes** (`q.since.mark`). The mark is read again on every page out of `q.since`, never copied into the cursor. It must be one of ours, else `cursor_expired` without a request; so is `none`: everything has to be read anew. `since` without a mark reads everything.
The default folder starts with its token, and the walk of folders is made every time, since a new folder has no other sign. When it ends, a folder of the mark that is neither in the list nor `home` is gone: `cursor_expired`, for nobody says which people were in it. A folder of the
mark starts with its token, a new one from the start. A row in a read that started with a token must be whole (`isWhole`), else `cursor_expired`: a member that is only left out would look like one that was emptied.

**Refusals.** A call with a token or a number of ours that ends in any 4xx but 401, 403, 408 and 429 (so 400, 404, 410) is `cursor_expired`. Without one: 404 for a folder of the list, its children or its people, is the notice `folder_gone`, count 1, and the read goes on; its token becomes `false`, so the mark leaves it out
and the next read of changes does not miss it. 404 for the default folder, its children or the top list is `not_found` (a mailbox that is not in the cloud answers so). All else keeps the code of `ctx.call`.

**`contact_groups`**: a page of the list gives ids and no rows, then each group is one page with one row by `import_group`; the id is the one in the answer. Ids of the list that are no ids: `bad_answer`. A group that is 404 by now: no row and the notice `group_gone`, count 1. An own member `members@odata.nextLink`: the notice `members_cut`, count 1. A group without
`members`: the cell `null`.

## Done when

- `sourceCases(microsoftContacts, microsoftFake)` passes with every case id of cases.ts and cases-extra.ts; `.tmp/intake-sources/microsoft_contacts.json` has `missing`, `repeated`, `badRequests`, `badBuilds`, `found` 0, and the report quotes KIMP20 to KIMP22
- `PEOPLE_SELECT.split(',')` equals `PEOPLE_MEMBERS`
- own describes, with `microsoftWorld(...)`: `objects` (groups refused with 400, 403, 404 and 503); `folder tree` (default folder listed and not, empty default folder, three levels, a loop, 201 folders, a folder that goes between two pages); `changes` (every kind in `change`, a new folder, a renamed one, a removed one, an empty round); `moved` (both orders of folders:
  the id is in `deleted` of one page and a row of another, stopped after each page in between); `lost state` (410 and 400 `syncStateNotFound`, rows that are not whole, tokens too long to keep, a folder without a token, a mark of another version); `sizes` (100, 7, 1; changed in the middle); `lists of folders` (150 folders by `$skip` and by `$skiptoken`, one removed between two pages);
  `groups` (gone meanwhile, cut members, over 100); `hostile answers` (links to other hosts, ids with slashes, `@removed` that is no object, wrong kinds)
- the three phases pass; last, the full run of the gate note

## Out of scope

Photos, shared folders of colleagues, the directory, colours of categories, matching duplicates, what becomes a person or a firm. A renamed folder: people who did not change keep the old name in `folder` until the next whole read (a known limit, a decisions line).
