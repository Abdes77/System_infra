# TIMPVMS04 · The source, pure part: columns, cells, the walk of folders, cursor and mark

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check of the step's test file, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`. The repository's typecheck does not cover test files, so run the gate's `tsc` line for yours too.
No full `pnpm verify` in this step: the run at the end of TIMPVMS05 covers it (docs/DECISIONS.md, the track's section).
**Reviewer.** Rerun only what your own change touches: no change, no run; otherwise the step's test, the type check and the phases.

This step may be built at the same time as TIMPVMS02 and TIMPVMS03: it needs neither and touches none of their files. Leave theirs alone, also when they are half done.

## Outcome

Everything of the source that needs no call stands in one pure file with table tests: which columns there are, what stands in each cell, in which order folders are
read, and how the place in a read and the mark are written, checked and kept within their size.

## Read

- autobuild/SPEC.md Q40.257 to Q40.259; docs/design/part-40-sources-review.md section 1 (V3, V7, V8)
- autobuild/reports/TIMPVMS01.md "Outlook facts"
- packages/server/src/intake/sources/define.ts, cells.ts, table.ts; pipedrive.ts lines 100 to 210 (`placeIn`, `cursorOf`, strict zod schemas) as the pattern

## Owns

- packages/server/src/intake/sources/microsoft-contacts-parts.ts, packages/server/test/intake/sources/microsoft-contacts-parts.test.ts (both new)
- `- TIMPVMS04:` lines in docs/DECISIONS.md

## Do not change

Everything else. The file is not imported by index.ts: it registers nothing.

## Interfaces

Pure: no call, no clock, no module state; nothing throws whatever it is given, for every value comes from outside. Types are imported from define.ts and table.ts. Export
`PEOPLE_FIELDS`, `GROUP_FIELDS` (`readonly SourceField[]`), `PEOPLE_MEMBERS`, `personCells(row, folderName)`, `groupCells(row)`, `hasInternalAddress(row)`, `isWhole(row)`, and the places below.
`pnpm check` refuses the bare words deal, contact, company, companies in code and strings of src, in any case; `contacts` and `companyName` pass. Never build such a word from parts.

### Columns

Fixed, key = column = label, `custom` false, in this order. "list" is JSON text of the entries in the vendor's order, type `other`; nothing in it: `null`. An empty text is `null` (`cellOf`). A member of another kind than named is `null`, never `[object Object]`.

| Column | From, type |
| --- | --- |
| `id`, `parentFolderId` | text |
| `folder` | the name of the folder it was read from, text; `null` in the default folder |
| `displayName`, `fileAs`, `givenName`, `middleName`, `surname`, `nickName`, `initials`, `title`, `generation`, `yomiGivenName`, `yomiSurname`, `yomiCompanyName` | text |
| `email` | the main address, email: `primaryEmailAddress.address`, else the first `address` of `emailAddresses`; one that is empty or starts with `/o=` (any case: a path inside Exchange, not an address) is passed over |
| `emailAddresses` | list of `{ name, address }`, each only if it is a text that is not empty |
| `phone` | the main number, phone: `mobilePhone`, else the first of `businessPhones`, else of `homePhones` |
| `mobilePhone` | phone |
| `businessPhones`, `homePhones` | list of texts |
| `businessStreet`, `businessCity`, `businessState`, `businessPostalCode`, `businessCountryOrRegion`, then the same five with `home` and `other` | `businessAddress.street` ..., text |
| `companyName`, `department`, `jobTitle`, `officeLocation`, `profession` | text |
| `businessHomePage` | url |
| `manager`, `assistantName`, `spouseName` | text |
| `children`, `imAddresses` | list of texts |
| `categories` | `choiceCell(value, undefined)`, multiChoice without options: the names come with the rows, the list of them needs a wider scope |
| `birthday` | date; see below |
| `birthdayText` | text; see below |
| `personalNotes` | longText, as it is |
| `createdDateTime`, `lastModifiedDateTime` | `isoTime`, dateTime |

**Birthdays** come as a moment in UTC whose hour means nothing: the date is the first ten characters of `isoTime`, never a local date. Year 1 and years from 4500 on mean "none": both cells `null`. Years 2 to 1604 mean "without a year" (from memory; 1604 is
the one Outlook uses): `birthday` `null`, `birthdayText` `--MM-DD`. Any other: `birthday` the date, `birthdayText` `null`. What `isoTime` refuses: `birthday` `null`, `birthdayText` the text as it came.

`PEOPLE_MEMBERS` is the list of members the cells read, in the order in which TIMPVMS03 asks for them (its `$select`; TIMPVMS05 tests that both are alike): `id`, `parentFolderId`, `displayName`, `fileAs`, `givenName`, `middleName`, `surname`, `nickName`, `initials`, `title`, `generation`, `yomiGivenName`, `yomiSurname`,
`yomiCompanyName`, `primaryEmailAddress`, `emailAddresses`, `mobilePhone`, `businessPhones`, `homePhones`, `businessAddress`, `homeAddress`, `otherAddress`, `companyName`, `department`, `jobTitle`, `officeLocation`, `profession`, `businessHomePage`, `manager`, `assistantName`, `spouseName`, `children`, `imAddresses`, `categories`,
`birthday`, `personalNotes`, `createdDateTime`, `lastModifiedDateTime`. `isWhole(row)`: every one is an own member of the row, `null` counts.

### Groups

`id`, `displayName` (text), `notes` (longText), `categories` (as above), `members` (list of `{ type, displayName, memberId, id }`, each only if a text that is not empty), `createdDateTime`, `lastModifiedDateTime` (dateTime). `idField` is `id`.

### The walk of folders

`Folder` is `[id, name, token]`: the token of its changes, `null` until it was read, `false` when Microsoft no longer knows the folder: it stays in the list, `next` and `markOf` pass over it. `addFolders(place, rows)` puts new folders at the end of the list and says `{ place, cut }`:

- an id that is the default folder's or is in the list already is passed over: so a tree that names its own ancestor ends, and the default folder is read once
- an id that is not `^[A-Za-z0-9_=-]{1,500}$` makes the answer `null` (the source says `bad_answer`)
- the name goes through `cleanText` and is cut at 255 characters, never inside a surrogate pair; an empty one stays `''`
- at most 200 folders, and ids and names of the list together at most 50,000 characters as JSON text; what is over is left out, and `cut` is how many

### Cursor and mark

Both are JSON text of a strict zod object with `v: 1`: the version of the constant `$select` and of this form. `readPlace(text)`, `readGroupPlace(text)` and `readMark(text)` give the value or `null` for everything else (not JSON, another version, unknown members, an index outside its list, wrong kinds); the source makes that `cursor_expired` without a request.

- **Place of `contacts`**: `{ v, s, n?, p?, last?, home, token, folders, lost? }`. `s`: `first` (the default folder), `top` (the first list of folders), `sub` (the children of folder `n`: 0 is the default one, `n` the `n`-th of the list) or `rest` (the people of folder `n`, from 1). `p`: where the list goes on, a token or a number, `last` with a number
  (the id before it). `home`: the id of the default folder, `null` until known. `token`: its token of changes
- **Mark**: `{ v, home, token, folders: [[id, token]] }`, or `{ v, none: true }` when no start for changes could be kept
- **Place of `contact_groups`**: `{ v, p?, last?, ids?, n? }`: the ids of one page of the list and which comes next, and where the list goes on
- `next(place, stop)`: the step after a finished one; `stop` true ends the walk and goes to `rest` 1 or the end. `first` → `top` → `sub` 0 (only if `home` is known), 1, 2, ... to the end of the list, also of folders found meanwhile → `rest` 1, 2, ... → `null` at the end
- `writePlace(place)`: at most 60,000 characters. If the text is longer, all tokens go out and `lost: true` stays in for the rest of the read; the answer says `{ text, lost }`. Without them ids and names (50,000) and one page token (8,192) always fit under the 65,536 the runner allows
- `markOf(place)`: `{ v, none: true }` when `lost`, or when the default folder or one of the list has the token `null`; else the tokens

## Done when

- `person cells` shows every column from a whole row, an empty one, and one with a wrong kind at every member; `main address`, `birthdays`, `whole rows` and `group cells` each a table of input and cell
- `folder walk`: a tree of three levels; one that loops; 201 folders; names of 255 characters with emoji at the cut and with quotes (longer as JSON); hostile ids
- `cursor and mark`: each stage written and read again; every damaged form gives `null`; `__proto__`; `next` over a whole tree that grows on the way; `limits`: 200 folders with tokens of 300 and of 2,000 characters, never over 60,000, `lost` stays
- describes `columns`, `person cells`, `main address`, `birthdays`, `whole rows`, `group cells`, `folder walk`, `cursor and mark`, `limits`; the test, the type check and the three phases pass

## Out of scope

Any call, `defineIntakeSource`, the fake, what becomes a person or a firm in the CRM.
