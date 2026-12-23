# TIMPVMS04 · The source, pure part: columns, cells, the walk of folders, cursor and mark

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check of the step's test file, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`. The repository's typecheck does not cover test files, so run the gate's `tsc` line for yours too.
No full `pnpm verify` in this step: the run at the end of TIMPVMS06 covers it (docs/DECISIONS.md, the track's section).
**Reviewer.** Rerun only what your own change touches: no change, no run; otherwise the step's test, the type check and the phases.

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
`PEOPLE_FIELDS`, `GROUP_FIELDS` (`readonly SourceField[]`), `PEOPLE_MEMBERS`, `personCells(row, folderName)`, `folderName(value)`, `groupCells(row)`, `hasInternalAddress(row)`, `isWhole(row)`, and the places below.
`pnpm check` refuses the bare words deal, contact, company, companies in code and strings of src, in any case; `contacts` and `companyName` pass. Never build such a word from parts.

### Columns

Fixed, key = column = label, `custom` false, in this order. "list" is JSON text of the entries in the vendor's order, type `other`; nothing in it: `null`. An empty text is `null` (`cellOf`). A member of another kind than named is `null`, never `[object Object]`.

| Column | From, type |
| --- | --- |
| `id`, `parentFolderId` | text |
| `folder` | `folderName(value)` of the folder it was read from, text; `null` in the default folder |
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

`folderName(value)`: a text through `cleanText`, cut at 255 characters, never inside a surrogate pair; anything else or an empty one is `null`.

### Groups

`id`, `displayName` (text), `notes` (longText), `categories` (as above), `members` (list of `{ type, displayName, memberId, id }`, each only if a text that is not empty), `createdDateTime`, `lastModifiedDateTime` (dateTime). `idField` is `id`.

### The walk of folders

**A cursor and a mark hold ids, numbers, codes and Microsoft's tokens only, never a text a person wrote.** So no folder name stands here: the source asks for the name of the folder it reads when it has rows to hand on.

`Folder` is `[id, token]`: the token of its changes, `null` until it was read, `false` when Microsoft no longer knows the folder: it stays in the list, `next` and `markOf` pass over it. `addFolders(place, rows)` puts new folders at the end of the list and says `{ place, cut }`:

- an id that is `home` or is in the list already is passed over: so a tree that names its own ancestor ends, and the default folder is read once
- an id that is not `^[A-Za-z0-9_=-]{1,500}$` makes the answer `null` (the source says `bad_answer`)
- at most 200 folders, and the list with `null` for every token at most 40,000 characters as JSON text (ids of Microsoft's have about 120 to 160, so 200 fit); what is over is left out, and `cut` is how many
- while `home` is `null`, a usable `parentFolderId` of a row that is neither in the list nor in `up` yet goes into `up`, at most 5: folders above, which may have the default one among their children

`learnHome(place, rows)`: while `home` is `null`, the first usable `parentFolderId` of rows of the default folder becomes it; one that is missing or no id leaves it `null`, which means "unknown" and is no fault. A folder of the list whose id is `home` is passed over by `next` and `markOf` from then on.

### Cursor and mark

Both are JSON text of a strict zod object with `v: 1`: the version of the constant `$select` and of this form. `readPlace(text)`, `readGroupPlace(text)` and `readMark(text)` give the value or `null` for everything else (not JSON, another version, unknown members, an index outside its list, wrong kinds); the source makes that `cursor_expired` without a request.

- **Place of `contacts`**: `{ v, s, n?, p?, last?, home, me?, token, folders, up?, q?, lost? }`. `s`: `first` (the people of the default folder), `top` (the first list of folders), `sub` (the children of folder `n`: 0 is the default one, `n` the `n`-th of the list, -1, -2, ... the entries of `up`), `rest` (the people of folder `n`, from 1) or `end`
  (nothing left but `q`). `p`: where the list goes on, a token or a number, `last` with a number (the id before it). `home`: the id of the default folder, `null` while unknown. `token`: its token of changes; `me: true`: that token came from `/me/contacts/delta` and goes back there only. `q`: ids of people still to be looked up
- **Mark**: `{ v, home, me?, token, folders: [[id, token]] }`, `home` may be `null` (then `me` is true); or `{ v, none: true }` when no start for changes could be kept
- **Place of `contact_groups`**: `{ v, p?, last?, ids?, n? }`: the ids of one page of the list and which comes next, and where the list goes on. Over 60,000 characters: `null`, and the source says `bad_answer`
- `next(place, changes, stop)`: the step after a finished one; `stop` true ends the walk.
  Everything read (`changes` false): `first` → walk → `rest` 1, 2, ... → `end`. Changes (`changes` true): walk → `first` → `rest` 1, 2, ... → `end`: there every folder is known before the first deletion is judged.
  The walk: `top` → `sub` 0 (only if `home` is known), 1, 2, ... to the end of the list, also of folders found meanwhile; then, while `home` is still `null`, `sub` -1, ... through `up`, and the folders these brought. After it `up` goes
- `queue(place, ids)`: puts ids into `q`, each once; `null` when `q` would be over 10,000 characters as JSON text (the source says `too_large`, so that the runner asks for fewer rows)
- `writePlace(place)`: at most 60,000 characters. If the text is longer, all tokens of changes go out and `lost: true` stays in for the rest of the read; the answer says `{ text, lost }`
- `markOf(place)`: `{ v, none: true }` when `lost`, or when the default folder or one of the list has the token `null`; else the tokens

The largest place without tokens of changes, which must always fit under the 65,536 characters the runner allows: list 40,000 and 200 for `false` in place of `null`, page token 8,194, `home` 502, `q` 10,000 (or `up` 2,515, never both), names and signs 200: 59,096. `limits` builds exactly this one.

## Done when

- `person cells` shows every column from a whole row, an empty one, and one with a wrong kind at every member; `main address`, `birthdays`, `whole rows` and `group cells` each a table of input and cell
- `folder walk`: a tree of three levels; one that loops; 201 folders; 100 folders with ids of 500 characters; hostile ids; `home` known, unknown, learned late, learned while it stands in the list; `up` with a root that names the default folder, and more than 5 of them
- `cursor and mark`: each stage written and read again; every damaged form gives `null`; `__proto__`; `next` over a whole tree that grows on the way, for a whole read and for one of changes; `queue`; `limits`: 200 folders with tokens of 300 and of 2,000 characters, the largest place named above, never over 60,000, `lost` stays
- one test puts names, addresses and folder names into every row given to these functions and finds none of them in a place or a mark
- describes `columns`, `person cells`, `main address`, `birthdays`, `whole rows`, `group cells`, `folder walk`, `cursor and mark`, `limits`; the test, the type check and the three phases pass

## Out of scope

Any call, `defineIntakeSource`, the fake, what becomes a person or a firm in the CRM.
