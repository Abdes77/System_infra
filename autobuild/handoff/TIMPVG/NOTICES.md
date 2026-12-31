# What the two Google sources say, for the screens of TIMPVW

Written by TIMPVGS10b, 24 December 2026. Sources: `google_sheets`, `google_contacts` in `packages/server/src/intake/sources/`.

A notice is `{ code, object?, column?, count }`, never a cell's text. Its sentence is `connectors:importNotices.<code>` (en and ar-XB), with
`{{count}}` where the count helps. `objects` and `fields` give notices with each page of the list, `read` with each page of rows.

- **Add up** the notices of `read` over all pages by `code` and `column`, and show one line for each; `column` is the column's name.
- `header_not_sure` comes from `fields` and again from the first page of `read`: show one, do not add them. `fields` looks at up to 220 rows, the
  first page at up to 20 (fewer with a smaller `size`), so the counts differ and that of `fields` is the better one. Show it before the import starts.
- A page with over 1,000 different notices gives one for each code, without the column.

## Google Sheets

`object` is the tab's key (`<spreadsheet id>:<tab id>`), the spreadsheet's id, or `link_<n>`, the n-th link the person gave.

| Code | Question, object or column | What the person should do |
|---|---|---|
| `link_not_valid` | objects, `link_<n>` | paste the link of the sheet itself |
| `not_a_google_sheet` | objects, spreadsheet | save the Excel file as a Google Sheet and link that |
| `sheet_not_found` | objects, spreadsheet | check the link |
| `sheet_not_allowed` | objects, spreadsheet | share the sheet with the connected account, or connect another |
| `tabs_not_checked` | objects, spreadsheet | nothing; a tab in the list may turn out to have no header |
| `tab_not_a_table` | objects, tab | nothing; a chart has no rows |
| `tab_name_not_read` | objects, tab | rename the tab |
| `tab_without_header` | objects, tab | move the table up into the first 20 rows, or nothing for an empty tab |
| `header_not_sure` | fields and first page of read | look whether the column names are the right row; delete a title of several cells above it, or name the column without a name |
| `too_many_columns` | fields | put the needed columns further left |
| `columns_not_looked_at` | fields | the same |
| `rows_above_header` | read | look whether a title only was left out |
| `columns_added` | read | read the columns again, then import; after `too_many_columns` it is about the same columns: put the needed ones further left |
| `cells_without_column` | read | the same; or name the column in the header row |
| `rows_added` | read | import again |
| `error_cells` | read, column | repair the formulas, import again |
| `loading_cells` | read, column | open the sheet, wait, import again |
| `currency_not_read` | read, column | choose the currency for the column, or give the cells a format that names it (`SEK`, `€`); also given when the currency is clear but the field is not of the type `money` |
| `time_cut` | read, column | format the column as date and time if the time matters |
| `time_zone_unknown` | read, column | set a time zone in the sheet's settings |
| `date_as_number` | read, column | correct the dates, or clear the date format of plain numbers |
| `time_as_number` | read, column | know that 1.5 is 36 hours, or format the column as a number |
| `percent_as_fraction` | read, column | know that 0.5 is 50%; the value is right |
| `zeros_cut` | read, column | format the column as plain text if the zeros matter (`01,234`, `01.234` for 1234, `007 kr`) |

## Google Contacts

| Code | Question, object or column | What the person should do |
|---|---|---|
| `too_many_options` | fields, `memberships` | nothing; the cell holds the label's id in place of its name |
| `row_repeated` | read | nothing; the later one of the same page counts |
| `row_without_id` | read | nothing; look for the person in Google Contacts if one is missing |
| `deleted_without_id` | read of changes | delete the person here by hand if needed |

## Other texts

- `connectors:google_contacts.objects.contacts` and `connectors:google_contacts.objects.contact_groups`: the names of the two objects, by the
  object's key. The `label` a source gives is English (`connectorText`); the names of tabs are the customer's own and have no key.
- `connectors:google_sheets.importNote`: show it before an import of a sheet starts, not after.

## What TIMPVW has to bound or know

- **N1.** Rows swapped, moved or deleted in the sheet during a read can leave a row out and give another twice without a notice. `importNote` is the
  only protection.
- **N2.** Of a contact these are never read: a second name, nickname or note, phonetic names, the name beside an e-mail address, an organisation's
  place, description and start date, the country code of an address, chat addresses, occupations, and what `PERSON_FIELDS` does not list.
- **N3.** Of a sheet: merged cells come as one filled cell and empty ones; the link behind a text, notes and images are not read. No notice.
- **N4.** Two page tokens of Google that take turns are followed until `too_many_rows` (about 250,000 calls, two days). Bound the calls or the time
  of one read in the job.
- **N7.** Not cleaned: a secret split over two texts. A secret of digits only that comes back as a JSON number is null.
- **N8.** Money is decimal text beside a currency column (`1234.5`, `EUR`): turning it into minor units is the importer's work. A date and time in an
  unknown zone has no `Z` at its end (`time_zone_unknown`): do not read it as UTC.
- **After `too_large` in the middle of contacts** the read stops with `cursor_expired`. Start the object again with the `size` of the stopped read
  (`read.size`), not with `pace.pageSize`, or it stops at the same page each time.
- **`row_repeated`** is about one page. The same id on two pages comes twice: save by id, the later one counts.
- **Codes a read stops with** (`bad_answer`, `cursor_expired`, `too_large`, `too_many_rows`...) are no notices and have no text here.
