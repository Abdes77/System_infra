# TIMPVMS02 · The made-up Outlook contacts

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check of the step's test file, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`. The repository's typecheck does not cover test files, so run the gate's `tsc` line for yours too.
No full `pnpm verify` in this step: the run at the end of TIMPVMS03 covers the fake (docs/DECISIONS.md, the track's section).
**Reviewer.** Rerun only what your own change touches: no change, no run; otherwise the step's test, the type check and the phases.

## Outcome

A fake of Microsoft Graph's contacts for the kit of `packages/server/test/intake/sources`, written before the connector and the source, with what a complete
read and a read of changes must give written out by hand. Later steps are held to it.

## Read

- autobuild/reports/TIMPVMS01.md "Outlook facts" and "Not confirmed"
- autobuild/steps/TIMPVMS03.md section "Interfaces" (the requests), TIMPVMS04.md sections "Columns" and "Groups", TIMPVMS05.md section "Reading" (what must come out)
- packages/server/test/intake/sources/kit.ts lines 78 to 185 (`SourceFake` and its parts), 355 to 520 (faults), and the cases `same-columns`, `mark`,
  `expired-mark`, `deleted`, `three-pages`, `bad-text`, `too-large`, `empty-body`, `repeated-cursor`, `never-ending`, `foreign-next`; fakes/sample.ts as example.
  Types are taken from there by import, never copied
- packages/egress/src/testing.ts lines 104 to 135: `req.query` keeps only the last of a repeated name, so read `req.url`

## Owns

- packages/server/test/intake/sources/fakes/microsoft.ts, packages/server/test/intake/sources/microsoft-fake.test.ts (both new)
- `- TIMPVMS02:` lines in docs/DECISIONS.md, the track's section

## Do not change

Everything of track TIMPV1 (kit, cases, breakers, other fakes); all of packages/*/src.

## Interfaces

`fakes/microsoft.ts` exports `microsoftFake: SourceFake` and `microsoftWorld(options?)`. Entry `{ connector: 'microsoft_contacts', settings: {}, secrets: {} }`; hosts
`graph.microsoft.com` first, `login.microsoftonline.com`; no `params`; no `posts`. Account `{ id: '7c0f5a1e-2b7d-4a53-9d58-0c6f1b2e9a41', label: 'tuva.nyberg@example.com' }`.
Every person, firm, address and number is invented by us; mail at `example.com`, phones from the ranges kept for fiction (+46 70 174 06 xx).

**Answers.** Stricter than Microsoft. Only GET. Without a bearer token of `tokens`: 401 `InvalidAuthenticationToken`. Errors have Graph's form `{ error: { code, message, innerError: { 'request-id', date } } }`.
Every request must have in its `prefer` header `IdType="ImmutableId"`; a delta request also `odata.maxpagesize=<1 to 1000>`; other preferences, an unknown path, an unknown, empty or
repeated query name, or another value of a constant one: 400 `BadRequest`. The paths and queries are those of the table in TIMPVMS03, nothing else.

- **Delta** of the default folder and of `/v1.0/me/contactFolders/{id}/contacts/delta`: the first call has the constant `$select`; a later one has `$skiptoken` or `$deltatoken` alone. A page
  holds `@odata.context`, `value` and exactly one of `@odata.nextLink` and `@odata.deltaLink`. Both links have the form Microsoft is believed to use,
  `https://graph.microsoft.com/v1.0/me/contactFolders('<id>')/contacts/delta?$skiptoken=<token>` (`$deltatoken=`), so another path than the one asked for. Tokens are opaque text of about
  300 characters with `-`, `_`, `.`, `~`, `%`-encoded in the link where a query needs it. A page has at most `odata.maxpagesize` rows. A folder that is a whole number of pages long still ends with a `deltaLink`
- A token taken no longer: a skip token 400 `syncStateNotFound`; a delta token 410 `syncStateNotFound` with a `location` header that holds an empty `$deltatoken`. A token of another folder, or changed: 400
- A changed row comes whole, with every selected member. A deleted one is `{ id, '@removed': { reason: 'deleted' } }`
- **Lists** (`contactFolders`, `childFolders`, `distributionLists`): 100 rows, then a next link with `$skip=<n>`, or with `$skiptoken=<token>` by an option; an unknown folder is 404 `ErrorItemNotFound`
- `/v1.0/me/contactFolders` lists the default folder (`Contacts`) by default, as Microsoft's example does, and `childFolders` one level at a time

**The mailbox.** 425 people in six folders. Ids are texts like Microsoft's: letters, digits, `-`, `_` and `=`, 60 to 160 characters, unique also when their case is ignored.

| Folder | In | People |
| --- | --- | --- |
| the default one | the top | 320 (three full pages of 100 and one of 20) |
| `Kunder` | the top | 45 |
| `Norr` | `Kunder` | 12 |
| `Äldre "2019" \| övriga` | `Norr` | 0: an empty folder still gives its token |
| `Leverantörer` | the top | 30 |
| `Privat` | the default one | 18 |

By hand in `cells`, in the default folder unless said otherwise:

1. everything filled: all name parts, three e-mail addresses with names, mobile, two business and two home phones, all three addresses whole, birthday `1980-05-17T11:59:00Z`, notes, two categories
2. a primary address that is not the first of the list; 3. only business phones; 4. only a home phone; 5. an address that starts with `/o=ExchangeLabs` first, a real one after it; 6. only such an address
7. birthday `1604-02-29T00:00:00Z`; 8. `0001-01-01T00:00:00Z`; 9. `4501-01-01T00:00:00Z`; 10. `1979-12-31T23:00:00Z`
11. no name, only `companyName`; 12. only an address; 13. every member null, `''`, `[]` or `{}` but the id, the folder and the times
14. notes of 30,000 characters with line breaks, quotes, emoji; 15. a category with `|` and one with a comma; 16. `=1+1` as a name; 17. and 18. the same `lastModifiedDateTime`
19. in `Norr` one with only a street in one address; 20. in `Privat` one with children and `imAddresses`

The rest is made by a formula of the row number. The first person of every page of the default folder has a `displayName`.

**Groups**: `Styrelsen` (four members, one of each type `contact`, `oneOff`, `mailbox`, `privateDL`; categories; notes), `VIP|Guld` (one member), `Tom` (none, no notes).

**The two objects**, both `paging: 'cursor'` (their first or later pages have no rows, and the kit's cases for offset lists need rows) and both with `fixedFields` ("Microsoft's list of
members is fixed"): `contacts`, `idField` `id`, `changes: 'mark'`, `raw` `{ id: 'id', text: 'displayName', textColumn: 'displayName' }`; `contact_groups`, the same with `changes: 'full'`. Columns and cells as TIMPVMS04 says.
`notices`: the sums a complete read of both gives by TIMPVMS04 and TIMPVMS05 (`internal_address` 2, column `email`); an empty folder gives none.

**`world()`**: `change('contacts')`: person 3 of the default folder gets a mobile; one new person there and one in `Norr`; a new folder `Nytt` in `Leverantörer` with two people; one deleted in the default folder, one in `Kunder`.
`mark` of the object names the five rows and the two ids. **No moved contact here**: the kit's cases `deleted` and `mark` refuse an id that is row and deleted in one read. `expireMarks` ends every delta token, `expireCursors` every
skip token. `addField` does nothing. `deleteRow` removes a person or a group.

**`microsoftWorld(options)`**, for the source's own tests, returns the same world with more members. Options: `defaultListed` (true), `lists: 'skip' | 'token'`, `groups` (a status every request for groups gets). Members: `movePerson(id, folderId)` (then `@removed` with
the reason `changed` in the old folder, a whole row with the same id in the new one), `removeFolder(id)` (404 from then on), `renameFolder`, `emptyDefault()`, `addFolders(n, under?)` (also one below the other), `loopFolders()` (a `childFolders` that names its own
ancestor), `endlessFolders()` (every folder has a new child), `partRows()` (changed rows bring only `id` and the changed member), `longTokens(chars)`, `noToken(folderId)` (a last page that is an empty 204), `removeGroup(id)`. Export the ids of the folders and of the people above.

**`asked`**: `odata.maxpagesize` of a delta request, else `null`. **`edit`**: `next`: on a delta answer or a list the `deltaLink` goes and `@odata.nextLink` is the same kind of link with `$skiptoken=<next>`; a `next` that is an address is written as it is; on one group nothing.
`noRows` empties `value`. `row` is given each row of a delta answer without `@removed`, or each row of a list, or the one group itself, and is written back in its place.
**`freeText`**: the names of all text a person typed (`displayName`, `givenName`, `companyName`, `personalNotes`, `street`, `address`, `name`, `notes`, ...), never `reason`, `type` or a link. **`ids`**: `id`, `parentFolderId`, `memberId`.
**`paths`**: whole patterns of the paths in TIMPVMS03. **`inputs`**: samples for every operation there, together using every query name (`$select`, `$skiptoken`, `$deltatoken`, `$top`, `$skip`, `$expand`).

The whole read must stay under 60 pages (the kit's case `stop-every-page` starts a new run for each).

## Done when

- microsoft-fake.test.ts shows each rule under "Answers", each folder, each person above, the groups, `change`, both `expire...`, each member of `microsoftWorld`, the three `edit`s, `asked`
- every column of both objects is written in at least one row; the expected cells are typed by hand, not computed by code that will be under test
- describes `answers`, `folders`, `people`, `groups`, `world`, `edit`, `asked`; the test, the type check and the three phases pass

## Out of scope

The connector, the source, running the kit's cases.
