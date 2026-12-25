## Reading from Google (track TIMPVG)

Two vendors behind the interface of "Reading from a connected platform (track TIMPV1)": the sheets a person links, and a
person's address book at Google. The source interface, the runner, the codes and the limits are those described there;
what hostile answers and tokens can do is in `docs/THREAT_MODEL.md`, "Data from a connected platform (track TIMPV1)".
There is no migration, table, procedure, job or screen, and nothing in the app starts a read yet. **Nothing here was
checked against Google:** no app is registered and no live answer was seen. What this section says about Google's own
behaviour comes from the types of two npm packages, the vendor notes and memory; the facts to settle are under "Not
confirmed" in `autobuild/reports/TIMPVGS01.md`.

### Connectors and sources

| | Sheets | Contacts |
| --- | --- | --- |
| Connector and source key | `google_sheets` | `google_contacts` |
| Feature key, off and in no plan | `intake.google_sheets` | `intake.google_contacts` |
| Host of the reads | `sheets.googleapis.com` | `people.googleapis.com` |
| The one scope | `spreadsheets.readonly` | `contacts.readonly` |
| Operations of an import | `import_spreadsheet`, `import_heads`, `import_page` | `import_page`, `import_groups`, `import_account`, `import_count` |
| Connection test (`check_access`) | asks for a constant spreadsheet that does not exist; 404 or 2xx passes | the count of the address book |
| Pace | 1 s between pages, 2 calls a page, 6 s a call | 700 ms, 200 people a page, 1 call, 10 s |

Both connectors are in `packages/server/src/connectors/types/google.ts`; the sources are `google_sheets.ts` (with the pure
part in `google-sheets-cells.ts`) and `google_contacts.ts` in `packages/server/src/intake/sources/`. Every operation is a
GET with `Authorization: Bearer`, a `fields` mask or constant parameters, at most 4 MiB of answer, and no URL taken from
an input or an answer.

**One Google app, one scope per connection.** Both sign in with `OAUTH_GOOGLE_CLIENT_ID` and `OAUTH_GOOGLE_CLIENT_SECRET`
(the pair `google_calendar` uses too), each asking for its own scope only. Neither has a `revokeUrl`: as far as is known,
a revoke at Google ends the person's whole grant to our app, so removing one connection would end the others. Removing
deletes our tokens and says nothing to Google. The sign-in host `oauth2.googleapis.com` stays for the token address.
Google gives a sheet's connection no account id or name with this scope.

### How a sheet is read

- The parameter `spreadsheets` holds 1 to 20 links or ids; a link is reduced to the id by a pattern. A tab is an object
  with the key `<spreadsheet id>:<tab id>`. The list comes a spreadsheet at a time, at most 20 tabs a page.
- The **header** is the first of rows 1 to 20 with two filled cells, else the first with one. A tab whose first 20 rows
  are empty is no object. The columns take the header's texts as names (`column_<n>` where empty), their keys are the
  column letters, and the last column is `row_number`, which is the row's id.
- Values and number formats come in **one call** (`spreadsheets.get` with a field mask), never the text of a formula.
- **A tab is found by its id.** Every later page asks `import_spreadsheet` first, then `import_page` for the header row,
  the last row handed on and the next rows. The cursor holds ids, numbers and hashes: of the spreadsheet, tab, title and
  time zone, of the header and of that last row. Another hash, or fewer rows or columns than before, is `cursor_expired`:
  the tab is read anew. Renaming a column between `fields` and the first page is `cursor_expired` too.
- No cursor holds a text of the customer's, and no range goes past the grid.
- A page holds at most 20,000 cells and 1,000 rows. After a page without a filled row the next asks for twice as many,
  up to 64 pages (64,000 rows of a narrow tab), because blank rows are expected to be left out of an answer. A long
  stretch that is too large or fails is halved for the rest of that blank part.
- At most 500 columns are looked at; a column with money takes two fields, and `row_number` one of the 500.
- A sheet is read whole each time (`full`); rows added at its end during a read are counted (`rows_added`), not read.

### How contacts are read

- Two objects: `contacts` (the person's own address book, no profiles) and `contact_groups` (the labels).
- `contacts` is read 200 at a time with Google's **page token**. Google wants the other parameters unchanged with a
  token, so the cursor keeps the token and the size of the first call.
- The end of a full read gives the **mark** `1.<size>.<sync token>`: a later read asks only what changed, and lists the
  people removed in `deleted`. The leading `1` is the version of the constant parameters; who changes them raises it, and
  an older mark is then `cursor_expired`. By Google's published types a sync token lasts 7 days; an expired one is
  `cursor_expired`, and the object is read whole.
- A person's id is the id of the `CONTACT` source, not `resourceName`, which can change.
- After a page token, an answer without a row, a next page or a sync token is `bad_answer`, not the end of the list.
- `contact_groups` is read whole each time.

### What a cell looks like

Every cell is text or empty.

| Value | Cell |
| --- | --- |
| Text, yes or no, number | the text; `true` or `false`; the shortest decimal without an exponent |
| A number shown with leading zeros or a `+` (a phone number, a postcode) | the shown form, where it reads as the same number; else the number and `zeros_cut` |
| Money | the number, and the ISO code in a column of its own where the format or shown text makes it clear |
| Date | `YYYY-MM-DD` |
| Date with time (sheet) | UTC by the sheet's time zone; with an unknown zone, local time without `Z` |
| Time of day | `HH:mm:ss` |
| Percent | the fraction (50 % is `0.5`) |
| A formula | its result |
| An error, or a cell still loading | empty, counted |
| A contact's lists (all e-mails, phones, addresses and so on) | JSON text, beside columns for the main entry |
| A contact's labels | the labels' names joined by `\|` |
| A birthday without a year | only the column `birthdayText` |

### What is left out

- Of a sheet: hyperlinks behind a text, the address behind a person chip, notes, images, formula texts; merged cells are
  expected to come as one filled cell and empty ones; charts and other tabs without cells; rows without a filled cell in
  the imported columns, and columns to their right (counted).
- Of a contact: a second name, nickname or note, phonetic names, the name beside an e-mail address, an organisation's
  place, description and start date, the country code of an address, chat addresses, occupations, and every field that
  the list of person fields in `google.ts` does not name.

### What a code means to a person

A read stops with a code; these are no notices.

| Code | Here | What the person does |
| --- | --- | --- |
| `signed_out` | the sign-in ended or was taken back | connect again |
| `not_allowed` | the connected account may not read this; possibly also a refusal for overuse | share the sheet with that account, or connect another |
| `not_found` | the sheet or tab is gone, or no header is in the first 20 rows | check the link or the tab |
| `rate_limited`, `quota_spent` | too many reads at Google | wait; a read goes on by itself, a list is asked again |
| `cursor_expired` | the sheet was changed while it was read, or Google takes a token or mark no longer | read the object again |
| `too_large` | still over the limit at one row or one person | shorten the row |
| `unavailable`, `bad_answer` | Google did not answer, or answered something unreadable | try again; report a repeated `bad_answer` |
| `refused` | more than 20 links, or no link could be used | correct the links |
| `too_many_rows` | over 250,000 rows | split the sheet |

What a sheet or address book lost or changed is said in **notices** (a code, the column or object, and a count, never a
cell's text), with a sentence for each under `connectors:importNotices.<code>`. When a screen shows them and what the
person should do is in `autobuild/handoff/TIMPVG/NOTICES.md`.

### Known limits

- A row moved or deleted while the sheet is read can leave a row out, or give one twice, without a message: a later page
  compares the header, the last row handed on and the number of rows only. The text for this is
  `connectors:google_sheets.importNote`.
- A sheet whose header or last read row holds a value that changes by itself (`NOW()`, `RAND()`) can end as
  `cursor_expired` each time.
- A row that is too large alone stays unread.
- Links and chips behind a text are not read.
- A page size lowered in the middle of a read of contacts may be refused by Google (`cursor_expired`); the object is then
  started again with the size of the stopped read (`read.size`), or it stops at the same page every time.
- One Google project is one quota for all workspaces together, and the platform has no pace of its own over them.
- Removing a connection leaves the grant at Google standing.
- The pages of `objects` and `fields` are asked by the caller without a pace; a 429 there is `rate_limited`, and the same
  cursor can be asked later.
- Until TIMPVH, a workflow step can call an `import_*` operation of a colleague's connection (`docs/THREAT_MODEL.md`,
  "The workflow gap, until TIMPVH"), so neither feature is granted to any workspace before it.
