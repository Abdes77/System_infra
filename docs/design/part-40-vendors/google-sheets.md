# Google Sheets (with Google Drive to pick the file)

Marks: **[S]** read at source: Google's own API description, repository or package, opened on 21 December 2026.
**[T]** second-hand: a search summary of the named page (P2 to P39, section 8) or a third party's page. Google's
documentation and help sites could not be opened from here, so everything known only from them is [T].
**[M]** from memory, not checked. **[D]** a conclusion or advice for the builder, not a vendor fact.

## In short

1. Ask for `https://www.googleapis.com/auth/drive.file` only. Sheets' `spreadsheets.get` and `values.get` and Drive's `files.get`, `files.export` and `changes.list` all accept it [S]. It is non-sensitive: no scope review and no yearly security assessment [T P2, P6]. There is no read-only form of it: the consent text says "See, edit, create, and delete only the specific Google Drive files you use with this app" [S]. The adapter must simply never write.
2. With `drive.file` the person must choose the file in Google's picker. There are two pickers: a JavaScript one for web pages, and a redirect one (`trigger_onepick=true` on the sign-in address) that needs no script but is documented for desktop and mobile apps [T P7, P8]. Test the second with our web client before relying on it.
3. The sheet has no fixed headers, no row ids and no "changed since" for rows. Changes can only be seen for the whole file. Then read the whole sheet again and compare [D].
4. A date is a plain number in the answer. Only the cell's number format tells a date from a number. Read the spreadsheet's time zone and locale once per file [S].
5. An uploaded `.xlsx` that was never converted is not a Google Sheet. The Sheets API refuses it with 400 `FAILED_PRECONDITION` [T P26]. Download its bytes with Drive and use the Excel reader.
6. While the Google project is in status "Testing", refresh tokens die after 7 days [S]. Publish it ("In production") before any customer connects.

## 1. Who uses it and what a small company keeps in it

All of this section is [M]: general knowledge of how such sheets look, not a vendor fact.

One-person firms, clubs, shops, trades and young companies use it as customer list, price list, order log, lead list
and task list. One spreadsheet often has several tabs, for example one tab per year, per salesperson or per status.

The user makes the headers. Expect:

| Column idea | Swedish headers often seen [M] | English headers often seen [M] | Trap |
| --- | --- | --- | --- |
| Company | Företag, Företagsnamn, Kund, Kundnamn, Bolag | Company, Customer, Client, Account | "Kund" may hold a person or a company |
| Person | Namn, Kontakt, Kontaktperson, Förnamn, Efternamn | Name, Contact, First name, Last name | often one column for the full name |
| E-mail | E-post, Epost, Mejl, Mail, E-postadress | Email, E-mail | two addresses in one cell, with comma, slash or line break |
| Phone | Telefon, Tel, Mobil, Mobilnummer, Telefonnummer | Phone, Mobile, Cell | leading 0 lost if stored as a number |
| Address | Adress, Gatuadress, Postnummer, Postnr, Ort, Stad, Land | Address, Street, Zip, Postal code, City, Country | postal code stored as a number |
| Registration no. | Org.nr, Orgnr, Organisationsnummer | VAT, Tax ID | in a sole trader's case this is a personal number: sensitive |
| State | Status, Kategori, Typ, Taggar | Status, Stage, Type, Tags | meaning is sometimes only in the cell colour |
| Money | Belopp, Summa, Pris, Värde, Omsättning | Amount, Value, Price | currency in the header, in the format, or nowhere |
| Dates | Datum, Senast kontaktad, Uppföljning, Skapad | Date, Last contact, Follow up, Created | text and real dates mixed in one column |
| Free text | Anteckningar, Kommentar, Övrigt, Info | Notes, Comments | may hold a whole history with dates inside |

Also expect: a title row above the headers; an empty first row or column; two header rows; section rows inside the data
("Göteborg"); a total row at the end; several tables side by side; duplicate or empty headers; check boxes; hidden old rows.
A sheet fed by Google Forms starts with a time column, "Tidstämpel" in Swedish and "Timestamp" in English [M]; its other
headers are the form's questions.

## 2. Export by hand

### 2.1 Where to click

| Fact | Mark |
| --- | --- |
| English: File > Download | [T] P20 |
| Swedish: Arkiv > Ladda ned (one Swedish help page writes "Ladda ned som", another "Hämta som") | [T] P21 to P24: the pages disagree, so instructions should say "Ladda ned" and allow for the others |
| CSV, English: "Comma-separated values (.csv, current sheet)" | [T] P20 |
| CSV, Swedish: "Kommaavgränsade värden (.csv)"; the current menu may add the words for "current sheet" | [T] P25, one add-on's listing |
| TSV, Swedish: "Tabbavgränsade värden (.tsv, aktuellt blad)" | [T] P24, Google Merchant Center help |
| Excel and OpenDocument: "Microsoft Excel (.xlsx)", "OpenDocument (.ods)". The exact Swedish words for these two | not found; the two English forms are [M]. Check in a Swedish account |
| Whole spreadsheet, all tabs: `.xlsx`, `.ods`, `.pdf`, web page | [T] P23 |
| One tab only: `.csv`, `.tsv` | [T] P23 |
| A person without edit rights may find download switched off by the owner. In the API: `capabilities.canDownload`, `copyRequiresWriterPermission`, `downloadRestrictions` | [S] fields exist |

### 2.2 What the file holds

| Question | `.csv` and `.tsv` | `.xlsx` and `.ods` |
| --- | --- | --- |
| Tabs | the active one only [T P23] | all, hidden tabs too [M] |
| File name | `<spreadsheet> - <tab>.csv` [M] | `<spreadsheet>.xlsx` [M] |
| Encoding | UTF-8 without byte order mark, no setting for it [T P27, forum] | inside the format |
| Separator | Sources disagree. Google's forum: always a comma, with no setting [T P28]. One third-party guide: a semicolon in locales with decimal comma [T P29]. Memory agrees with the comma [M]. The reader must detect it, not assume it | none |
| Values | the values as shown, rounded and formatted as in the cell [M]; no Google page found that says so. Formulas are gone, only results remain [T P23] | real values, number formats and formulas [T P23] |
| Numbers, Swedish locale | as shown: decimal comma, so the cell is quoted, for example `"1 250,50"`; the thousands space may be a no-break space [M]. Quoting of decimal commas: [T] P29 | real numbers |
| Dates | as shown, in the format of the cell or locale, for example `2026-03-09` for Swedish [M] | real dates |
| Yes/no | `TRUE`, `FALSE` [M] | booleans |
| Errors | the text, for example `#N/A`, `#REF!` [M] | error cells |
| Hidden and filtered-out rows | included, say most third-party guides; one says the opposite [T P30] | included [M] |
| Merged cells | value in the first cell, the rest empty [M] | merge information kept [M] |
| Comments, notes, colours, links behind a text, drop-down lists | lost [M] | mostly kept [M] |

What decides the number and date forms is the **spreadsheet's** locale, not the person's language: the Sheets API says
this of its formatted values [S]. That the CSV file behaves the same is [M].

Advice [D]: ask the customer for `.xlsx`. It has every tab, real dates and real numbers. Take CSV when offered.

### 2.3 Headers

Headers are what the user typed. They never follow the account's language. Exception: the first column of a Forms sheet
follows the language in use when it was made [M].

## 3. API for reading

### 3.1 Sign-in (OAuth 2, authorization code)

| Item | Value | Mark |
| --- | --- | --- |
| Authorize address | `https://accounts.google.com/o/oauth2/v2/auth` | [S] A3 |
| Token address | `https://oauth2.googleapis.com/token` | [S] A3 |
| Revoke address | `https://oauth2.googleapis.com/revoke` | [S] A3 |
| Token check | `https://oauth2.googleapis.com/tokeninfo` | [S] A3 |
| PKCE | `code_challenge` with `code_challenge_method` is supported by the client library | [S] A3 |
| To get a refresh token | `access_type=offline`. It is returned only on the first authorization | [S] A4 |
| To get one again | add `prompt=consent` | [T] P10 |
| Granted scopes | the person may untick a scope; compare the `scope` in the token answer with what was asked | [T] P10 |
| Client secret | needed at the token address for a web client; sent in the body (`client_secret`) works | [M] |
| Access token life | about one hour (`expires_in` near 3600) | [S] A2 shows 3599 in an example |
| `redirect_uri` | must match a registered one exactly, else `redirect_uri_mismatch` | [T] P10 |

Refresh tokens stop working when:

| Reason | Mark |
| --- | --- |
| The project has publishing status "Testing" with user type "External": after **7 days**. Exception: only name, e-mail and profile scopes were asked | [S] A4; the exception [T] P9 |
| Not used for 6 months | [S] A4 |
| Too many live tokens. The number is 100 per Google account per client id; the oldest is dropped without warning | [S] A4 that a limit exists; number [T] P9 (an older page says 50) |
| The person revokes the app's access | [T] P9 |
| Password change, only if the token has Gmail scopes (not our case) | [S] A4 |
| A Workspace administrator's session length rule, or an admin block | [T] P9, P19 |

All of them show as `invalid_grant` when the token is refreshed [T P9]. Treat it as "connect again", not as a fault to retry [D].
One company connecting many times with one Google account uses up the 100 tokens; reuse the connection [D].

### 3.2 Scopes

| Scope (`https://www.googleapis.com/auth/…`) | Consent text [S] | Class | What it brings to a public app |
| --- | --- | --- | --- |
| `drive.file` | See, edit, create, and delete only the specific Google Drive files you use with this app | non-sensitive, "recommended" [T P2, P3] | no scope verification; only the lighter brand verification to show name and logo [T P6]; no security assessment [T P3] |
| `spreadsheets.readonly` | See all your Google Sheets spreadsheets | sensitive [T P3] | verification: justification, demo video, home page, privacy policy; up to about 10 days [T P4, P5]. No security assessment [M] |
| `drive.metadata.readonly` | See information about your Google Drive files | **restricted** [T P2]; one old page says otherwise | restricted verification and a security assessment (CASA) if data passes a server |
| `drive.readonly` | See and download all your Google Drive files | **restricted** [T P2] | the same; also only allowed kinds of app: backup and sync, productivity tools with their own interface to Drive files, reporting on sharing [T P11] |
| `spreadsheets`, `drive` | write access to all | sensitive; restricted | do not ask |

The security assessment (CASA): every app that can reach restricted data from a server; at least **every 12 months**, counted
from the last letter of validation; paid to an outside assessor, Google's own range is 500 to 4,500 US dollars; 2 to 3
weeks for tier 2, 4 to 6 weeks for tier 3 [T P12, P13].

**Narrowest useful set: `drive.file` alone.**

- It is enough for `spreadsheets.get`, `values.get`, `values.batchGet`, `files.get` (also `alt=media`), `files.list`, `files.export`, `files.download`, `changes.list` and `about.get`: each lists it as an accepted scope [S].
- `values.*` and `spreadsheets.get` do not accept `drive.metadata.readonly` [S].
- `about.get?fields=user` gives the signed-in person's name and address with `drive.file` [S for the scope and the field `user`]. So `openid` and `email` are not needed to show which account is connected [D]. This matters because the redirect picker refuses `drive.file` together with any other scope [T P7].
- A scope covers a whole spreadsheet, never one tab [T P3].

**Conflict with "read scopes only" [D].** `drive.file` allows writing to the chosen files. The read-only alternative,
`spreadsheets.readonly`, reaches *all* the person's sheets and needs verification. Recommendation: keep `drive.file`; the
connector defines only GET operations; say so on the screen. This is an exception to the rule of the plan and should be written down.

### 3.3 Picking the file

A file becomes readable under `drive.file` when the person opens it with the app or picks it in Google's picker [T P2].
Pasting a link to the sheet is not enough [D from the same rule].

**A. The web picker (JavaScript in our page)**

| Item | Fact | Mark |
| --- | --- | --- |
| Scripts | `https://apis.google.com/js/api.js` (loads module `picker`); `https://accounts.google.com/gsi/client` only if the browser itself gets the token | [S] A2, A5 |
| Enable in the project | Google Picker API, Google Sheets API, Google Drive API | Picker: [T] P7; others [M] |
| `setOAuthToken(token)` | required: an access token of the person with the scope. The token must reach the browser | [T] P8, [S] A2 |
| `setAppId(id)` | the Cloud **project number** (not the project id). Required for `drive.file`. Same project as the OAuth client | "required", "project number": [T] A6; same project: [T] P15 |
| `setDeveloperKey(key)` | a browser API key. Restrict it to our page's address **and** `https://docs.google.com/*`, because the picker runs in a frame on that host; restrict it to the Picker API (and Drive API if used) | [T] P14 |
| Can the key be left out | Google's own web component sends it only if given, so the picker can be built without; whether it then works is not confirmed | [S] A2 for the code; test it |
| `setOrigin(origin)` | protocol and host of the top page, needed when our page itself runs in a frame | [T] A6 |
| `setLocale('sv')` | language code; unknown ones fall back to `en-US` | [T] A6 |
| Show only what we can read | view `google.picker.ViewId.SPREADSHEETS`, or `setMimeTypes` with `application/vnd.google-apps.spreadsheet` and the `.xlsx` type | [T] A6 |
| Several files | feature `MULTISELECT_ENABLED`; `setMaxItems(n)`. The picker's own upper limit | [T] A6; upper limit not found |
| View mode | `DocsViewMode.LIST` is recommended with `drive.file`: no right to thumbnails | [T] A6 |
| Shared drives | `DocsView.setEnableDrives(true)` shows **only** shared drives, so add a second view. Not together with `setOwnedByMe`, `setStarred`, `setParent` or `setFileIds` | [T] A6 |
| Feature `SUPPORT_DRIVES` | the reference page says it is needed; the type package says it is deprecated and included by default | [T] P16 against A6: they disagree |
| Answer | `action` (`picked`, `cancel`), `docs[]` with `id`, `name`, `mimeType`, `url`, `sizeBytes`, `lastEditedUtc` and more | [S] A2 for most; `lastEditedUtc` [T] A6 |
| Page policy (CSP) | scripts from `apis.google.com` and `accounts.google.com`; frames from `docs.google.com`, `drive.google.com`, `accounts.google.com`; images from `*.googleusercontent.com`; connections to `*.googleapis.com`; fonts from `fonts.gstatic.com`; often inline styles | [S] A2 |
| Ready component | `@googleworkspace/drive-picker-element` 0.7.3 and `-react` 0.2.0, Apache-2.0, default scope `drive.file` | [S] A2 |

**B. The redirect picker (no script in our page)**

| Item | Fact | Mark |
| --- | --- | --- |
| How | the normal authorize address plus `trigger_onepick=true` and `prompt=consent`, `access_type=offline`. After consent Google shows the picker, then redirects to us | [T] P7 |
| Scope | `drive.file` only; no other scope in the same request | [T] P7, P8, P18 |
| Answer | on our redirect address: `code`, `state` and `picked_file_ids` (ids joined by commas). Cancelling gives an `error` parameter | [T] P7, P18 |
| Options | `allow_folder_selection=true` | [T] P7 |
| Options seen elsewhere | `allow_multiple=true`, `mimetypes=…` | [T] P18, two developers' notes; not found in what was seen of Google's guide |
| Input to preselect a file | not found | check the guide |
| Made for | desktop and mobile apps; "for a client page use the web picker" | [T] P7, P17 |
| Works with a client of type "Web application" | **not confirmed.** One developer reads the guide as covering it but had no real pick tested; another used a "Desktop app" client | [T] P17, P18 |
| Must open in | the system browser, not an embedded web view | [T] P8 |

What B means for this repository [D]: `trigger_onepick`, `prompt` and `access_type` can be set as `extraParams` of
the connector today; none is reserved. The callback must be changed: `readOAuthQuery` (`packages/server/src/connectors/oauth/callback.ts`) keeps only `state`, `code` and `error`, and drops `picked_file_ids`. B needs no API key,
no Google script, no change to the page policy, and never puts a token in the browser. Try B first; A is the
documented way for web pages and the fallback. Treat `picked_file_ids` as untrusted input: check each id's shape, then call `files.get` with the
connection's own token.

**Does the grant last?** The grant is per person and per file for this app [T P31]. That a later refresh token can still read a file
picked earlier is what server-side users of `drive.file` rely on [M]; no Google sentence saying it was seen. One
project's notes suggest the grant sits with app and account and not with a token, and disappears when the person removes the app in
their Google account [T P32]. Test: pick, refresh the token the next day, read. If a file is no longer readable, ask the
person to pick it again [D]. The Drive field `isAppAuthorized` says "Whether the file was created or opened by the
requesting app" [S].

### 3.4 Hosts for the gate

| Host | Used for | Mark |
| --- | --- | --- |
| `accounts.google.com` | authorize page (browser only) | [S] |
| `oauth2.googleapis.com` | token, refresh, revoke | [S] |
| `sheets.googleapis.com` | Sheets API, path `/v4/` | [S] |
| `www.googleapis.com` | Drive API, path `/drive/v3/`; also `alt=media` and `/export` | [S]; that bytes come without a redirect: [M] |
| Host of the result of `files.download` | the long-running download answers with an address on another host | [M]; host not found, so do not use this method |
| `docs.google.com`, `*.googleusercontent.com` | the addresses in `exportLinks` and their redirects | [M]; do not use them, use the API |
| `apis.google.com`, `accounts.google.com`, `docs.google.com` and others of the page policy above | browser, only for picker A | [S] |

### 3.5 Calls

| Step | Call | Notes |
| --- | --- | --- |
| Look at the file | `GET https://www.googleapis.com/drive/v3/files/{id}?supportsAllDrives=true&fields=id,name,mimeType,modifiedTime,version,trashed,size,driveId,shortcutDetails,capabilities(canDownload)` | [S]. `supportsAllDrives` is false by default, so always send it. Without `fields` only a few basic fields come [M] |
| Structure | `GET https://sheets.googleapis.com/v4/spreadsheets/{id}?fields=properties(title,locale,timeZone),namedRanges,sheets(properties(sheetId,title,index,sheetType,hidden,gridProperties),merges,basicFilter(range),tables(tableId,name,range,columnProperties))` | [S] field names. No cell data comes |
| Values, one range | `GET …/v4/spreadsheets/{id}/values/{range}?majorDimension=ROWS&valueRenderOption=…&dateTimeRenderOption=…` | [S] |
| Values, several ranges | `GET …/v4/spreadsheets/{id}/values:batchGet?ranges=…&ranges=…` | [S]; answers `valueRanges[]` in the order asked |
| Cells with formats | `GET …/v4/spreadsheets/{id}?ranges=…&fields=sheets(properties(sheetId),data(startRow,startColumn,rowMetadata(hiddenByUser,hiddenByFilter),columnMetadata(hiddenByUser,hiddenByFilter),rowData(values(effectiveValue,formattedValue,effectiveFormat(numberFormat),hyperlink,note,chipRuns))))` | [S]. Once `fields` is set, `includeGridData` is ignored |
| Uploaded Excel file | `GET https://www.googleapis.com/drive/v3/files/{id}?alt=media&supportsAllDrives=true` | [S] |
| Export of a Google Sheet | `GET https://www.googleapis.com/drive/v3/files/{id}/export?mimeType=…` | [S]; at most **10 MB** of exported content |

`mimeType` tells which way to go: `application/vnd.google-apps.spreadsheet` is a Google Sheet [T A6];
`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` is an uploaded Excel file [T P33];
`application/vnd.google-apps.shortcut` points to another file through `shortcutDetails.targetId` and `targetMimeType` [type name M, fields S].
The target of a shortcut may not be covered by the grant [M]: ask the person to pick the file itself.

**The range.** A1 or R1C1 notation [S]. A tab name alone means the whole tab [M; the discovery file shows `Sheet1` meaning the unbounded sheet, S].
Put the name in single quotes, double a quote inside it, and percent-encode the whole range [M].

**Paging.** Neither Sheets call has a page token [S: no such parameter]. Make pages from row blocks, for example
`'Kunder'!A2:Z1001`. The cursor is tab id plus next row [D]. `gridProperties.rowCount` and `columnCount` give the end [S].
A range starting outside the grid gives a 400 [M]. There is no snapshot between pages: read Drive's `version` before the
first and after the last page, and start again if it changed [D].

**Sizes.** A Google Sheet holds at most 10 million cells or 18,278 columns over all tabs [T P34]. There is no hard size limit for a
request; about 2 MB is recommended; a request that runs over 180 seconds times out [T P35]. Cells with formats weigh many
times more than plain values, so use small blocks there (start with 500 rows) [D]. The gate's own answer size limit also counts.

**What is left out**

| Thing | Behaviour | Mark |
| --- | --- | --- |
| Empty trailing rows and columns | left out by `values.*`. Rows have different lengths; pad each to the header's width. `values` may be missing for an empty range | [S]; missing for empty [M] |
| `range` in the answer | the whole range asked, even if values are fewer | [S] |
| Merged cells | `values.*` gives the value only in the top-left cell, no sign of the merge. `merges` in the structure call shows them | [T] P36; `merges` [S] |
| Hidden rows, columns, filtered rows, hidden tabs | returned like all others. See `hiddenByUser`, `hiddenByFilter`, `properties.hidden` | fields [S]; "returned" [M] |
| Tabs that are not grids | `sheetType` is `OBJECT` (a chart) or `DATA_SOURCE` (BigQuery data). Skip both | [S] types |
| Colours, notes | not in `values.*`; `note` and formats are in the cells call | [S] |

### 3.6 Values, dates, errors

`valueRenderOption` [S]:

| Value | Gives | Use |
| --- | --- | --- |
| `FORMATTED_VALUE` (default) | text as shown, by the **spreadsheet's** locale, not the caller's | phone numbers, postal codes |
| `UNFORMATTED_VALUE` | JSON number, text or boolean, calculated | numbers, money, dates |
| `FORMULA` | the formula's text | never needed |

`dateTimeRenderOption` [S]: `SERIAL_NUMBER` (default) or `FORMATTED_STRING`. Ignored with `FORMATTED_VALUE`. Note:
`UNFORMATTED_VALUE` with `FORMATTED_STRING` gives date cells as text and other number cells as numbers: a cheap way to spot dates [D from S].

**Serial dates.** Whole part: days since 30 December 1899. Fraction: part of the day. 1900 is not a leap year [S].
So 1 is 31 December 1899 [D]. The number has no time zone; it is wall-clock time in the spreadsheet's `properties.timeZone` [T P37].
That is a CLDR name such as `America/New_York`, or a custom one such as `GMT-07:00` when not recognised [S]. To UTC: build the local date and time, then
convert with that zone. For date-only cells do no zone step. Round to whole seconds [D].

**Locale.** `properties.locale`: `en`, `fil` or `en_US` style [S]; Swedish is `sv_SE` [M]. Needed for text that looks like
a number or date.

**Date or number?** All are `effectiveValue.numberValue`. Decide in this order [D, from fields S]:

1. The tab has a `tables` entry over the column: `columnType` is one of `DOUBLE`, `CURRENCY`, `PERCENT`, `DATE`, `TIME`, `DATE_TIME`, `TEXT`, `BOOLEAN`, `DROPDOWN`, `FILES_CHIP`, `PEOPLE_CHIP`, `FINANCE_CHIP`, `PLACE_CHIP`, `RATINGS_CHIP` [S]. `columnIndex` counts from the table's first column [S].
2. `effectiveFormat.numberFormat.type`: `DATE`, `TIME`, `DATE_TIME` are dates or times; `NUMBER`, `PERCENT`, `CURRENCY`, `SCIENTIFIC`, `TEXT` are not [S]. `effectiveFormat` includes the number format a formula worked out [S]. It is missing if equal to the spreadsheet's `defaultFormat` [S]: then plain number.
3. No format at all: a number. Do not guess dates from size (46,000 can be a price).
4. A `CURRENCY` format's `pattern` may show the currency (`kr`, `€`) [S that `pattern` exists; content M]. A `pattern` may be missing: then the locale's default is used [S].
5. A `PERCENT` cell of 25 % has the value 0.25 [M].
6. Text cells stay text. A date typed in a form the locale does not know is text [M].

To save quota, ask formats for the first 200 rows and take the most common one per column; then read plain values. Where a
column is mixed, read formats for all rows [D].

**Numbers that are not numbers [D, M].** `0701234567` typed into an automatic cell is stored as 701234567. Long numbers over 15
digits lose digits. For columns mapped to phone, postal code or registration number take `formattedValue`, and
let the phone step add the country.

**Errors.** `effectiveValue.errorValue` has `type`: `ERROR`, `NULL_VALUE`, `DIVIDE_BY_ZERO`, `VALUE`, `REF`, `NAME`, `NUM`, `N_A`,
`LOADING`, and a `message` in the spreadsheet's language [S]. In `values.*` they come as text: `#ERROR!`, `#NULL!`, `#DIV/0` (so written in the description; the sheet itself shows `#DIV/0!` [M]),
`#VALUE!`, `#REF!`, `#NAME?`, `#NUM!`, `#N/A`, `Loading...` [forms S, that `values.*` returns them M]. Treat as empty plus a row warning. `LOADING`: read again later.

**Other cell facts** [S]

| Field | Meaning |
| --- | --- |
| `effectiveValue` | one of `numberValue`, `stringValue`, `boolValue`, `errorValue`. For a formula: its result. `userEnteredValue` holds the formula; do not read it |
| `formattedValue` | as shown to the user |
| `hyperlink` | the link of the cell; empty if the cell has several |
| `chipRuns[].chip.personProperties.email` | a person chip: a real e-mail address behind a shown name |
| `chipRuns[].chip.richLinkProperties.uri` | link to a Drive file and other Google things |
| `dataValidation.condition` | `ONE_OF_LIST` with `values[].userEnteredValue`, or `ONE_OF_RANGE`: the choices of a drop-down. `allowMultipleSelections`: several choices in one cell |
| `namedRanges[]` | `name` and `range`; may mark the customer list |
| `GridRange` | zero-based, end not included, a missing index means unbounded; `sheetId` 0 may be left out [last point M] |

### 3.7 Changes since a time

| Way | What it says | Mark |
| --- | --- | --- |
| `files.get` with `modifiedTime` | last change by anyone, RFC 3339 | [S] |
| `files.get` with `version` | a number that only grows, for every change on the server, "even those not visible to the user" | [S] |
| `changes.getStartPageToken`, then `changes.list?pageToken=…` | which files changed or were removed. `nextPageToken` for more; `newStartPageToken` for next time. Both do not expire. `pageSize` 100, at most 1000. Accepts `drive.file` | [S] |
| Which files appear with `drive.file` | probably only the picked ones | not found; [D] guess |
| Row-level changes | none. `headRevisionId` and `md5Checksum` exist only for files with binary content | [S] for the two; "none" [M] |

Advice [D]: one import has a few files, so call `files.get` per file and skip `changes.list`. If `version` is the same,
stop. If it moved, read all and compare a hash per row. `version` can move with no change in any cell. Whether
a recalculation (`NOW()`, `IMPORTRANGE`) moves `modifiedTime` was not found: with such formulas a sheet may show new
values with an old time, so the last run before cut-over must always read everything.

**Row identity [D].** Rows have no id. A row number changes when someone sorts or inserts. Use a key column the plan
chooses (e-mail, customer number, registration number). Without one, use a hash of name plus e-mail plus phone, and warn that an edited row may
come in as new. A tab is stable by `sheetId`: it "cannot be changed once set" [S]; its title is not.

### 3.8 Limits and errors

| Limit | Value | Mark |
| --- | --- | --- |
| Sheets reads, whole project | 300 a minute | [T] P35 |
| Sheets reads, per user and project | 60 a minute | [T] P35 |
| Sheets per day | no limit while under the minute limits | [T] P35 |
| Drive, whole project | 1,000,000 units a minute | [T] P38 |
| Drive, per user and project | 325,000 units a minute | [T] P38 |
| Drive units | metadata `files.get` 5; `files.list`, `changes.list` 100; `alt=media`, `files.export` 200 | [T] P38 |
| Sheets price | none | [T] P35 |
| Drive price | from 1 April 2027 only for projects that opt in to the paid tier, above large daily free amounts. Projects that do not opt in are slowed, not billed | [T] P38 |

The 300 a minute is shared by **all our customers**. One batch call counts as one request [M], so prefer `values:batchGet` and large
blocks, and pace per project, not only per connection [D].

| Answer | Meaning | Do |
| --- | --- | --- |
| 429, Sheets | limit reached; the minute's amount refills after a minute [T P35] | wait 1, 2, 4 … seconds plus up to 1 second at random, at most 32 or 64 [T P35] |
| 403 `userRateLimitExceeded`, or 429, Drive | limit reached [T P39] | the same |
| `Retry-After` header | not found | use it if present, do not need it |
| 400 `FAILED_PRECONDITION`, "This operation is not supported for this document" | an Office file, not a Google Sheet [T P26] | read with `alt=media` |
| 400 `INVALID_ARGUMENT` | bad range or a tab that was renamed [M] | read the structure again |
| 401 `UNAUTHENTICATED` | access token over [M] | refresh once |
| 403 `PERMISSION_DENIED` | no right, API not enabled, or admin block [M] | say so; no retry |
| 403 `exportSizeLimitExceeded` | over 10 MB [M for the reason, S for the limit] | read by ranges |
| 404 | deleted, or **not picked under `drive.file`** [M; one forum post says such files are invisible, T P31] | ask to pick again |
| 500, 503 | short fault [M] | retry with waits |

Error body, Sheets: `error` with `code`, `message`, `status` [T P26], sometimes `details` [M]. Drive: `error` with `code`, `message` and
`errors[]` holding `domain` and `reason` [M].

### 3.9 `files.export`

Only for Google Sheets; at most 10 MB [S]. `text/csv` and `text/tab-separated-values` give the **first tab only** [T P33].
`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` gives all tabs [T P33 for the format; all tabs M]. OpenDocument:
`application/vnd.oasis.opendocument.spreadsheet` [M]. The live list is `about.get?fields=exportFormats` [S].

Choice [D]: for a small sheet, exporting `.xlsx` and using the Excel reader costs one call and keeps formats, dates and all
tabs. It is a good first version: one reader for hand exports, uploaded Excel files and Google Sheets. It loses `tables`, chips and `sheetId`
[M], and fails above 10 MB; there the ranges are needed. An `.xlsx` has no time zone: take it from `properties.timeZone`.

## 4. Settings worth bringing over

| Setting | Where | Becomes |
| --- | --- | --- |
| Time zone | `properties.timeZone` [S] | proposal for the workspace's time zone |
| Locale | `properties.locale` [S] | default for number and date reading; language proposal |
| Drop-down choices | `dataValidation`, or `tables[].columnProperties[].dataValidationRule.condition` (only for `DROPDOWN`) [S] | options of a choice field; several per cell: multiChoice |
| Column types | `tables[]` or number formats [S] | type of a new field |
| Currency | `CURRENCY` pattern [M] | proposal for the currency; ask the person |
| Tab names | `sheets[].properties.title` [S] | sometimes a status, year or owner for all its rows; offer as a fixed value [D] |

There are no users, pipelines, tags or permissions worth reading. Sharing rights must not be imported (plan, section 1).

## 5. Mapping to the CRM template

Columns are user-made, so the source side is an idea, matched by the header dictionary.

| Source idea | Record type and field | Note |
| --- | --- | --- |
| Company name | company `name` (required) | the same company on many rows: one company |
| Website | company `website` | add `https://` if missing |
| Industry | company `industry` | choices: technology, finance, healthcare, retail, manufacturing, education, other |
| Number of employees | company `size` | s1_10, s11_50, s51_250, s251_1000, s1000_plus |
| Street, postal code, city, country | company `address` | join the columns, one line each |
| First name | contact `first_name` | |
| Last name | contact `last_name` (required) | |
| Full name in one column | contact `first_name` + `last_name` | one word only: put it in `last_name` |
| Name without a person | company `name` | info@ addresses and "AB", "HB", "Ltd" are hints |
| E-mail | contact `email`; company `email` if there is no person | one only; the second has no home |
| Phone, mobile | contact `phone`; company `phone` | one only |
| Title, role | contact `job_title` | |
| Tag, category | contact `tags` | options today: customer, partner, vip, newsletter, cold; others become new options |
| Last contacted | contact `last_contacted` | date and time, from the sheet's time zone |
| Responsible | `owner` | text or a person chip's e-mail; matches a user or a proposed invitation |
| Notes, comments; cell `note` | note `body`, with `company` or `contact` | |
| Prospect not yet a customer | lead `name`, `email`, `phone` | |
| Deal, quote, project value | deal `name` (required), `amount`, `stage` (required), `expected_close`, `probability`, `description` | stages: lead, qualified, proposal, negotiation, won, lost |
| To do, follow up | task `title` (required), `due`, `done`, `priority` | a lone "follow up" date needs a made title |
| Call or meeting log | interaction `kind`, `subject` (required), `happened_at` (required), `body` | |

No home in the template: a contact's address, birthday, photo, second e-mail, second phone; registration number, customer
number, second address of a company; cell colours; comment threads. They become new fields, or go to "Other imported
details".

Note: in `templates/crm/objects/contact.json` only `last_name` is required today; `first_name` is not.

## 6. What the platform's owner must do before a live test

| Step | Fact | Mark |
| --- | --- | --- |
| 1. Google Cloud project | free; one for tests and one for production | [M] |
| 2. Enable APIs | Google Sheets API, Google Drive API, Google Picker API | [T] P7 for the Picker; others [M] |
| 3. Consent screen ("Google Auth Platform": Branding, Audience, Data Access) | user type External; app name, support e-mail, home page, privacy policy, authorized domain | [T] P5; authorized domain and names of the tabs [M] |
| 4. Scope | add only `drive.file` | [D] |
| 5. OAuth client | type "Web application"; redirect address `https://<app host>/api/connections/oauth/callback`. For picker A also the page's origin | [D] from `docs/HOWTO.md`; origin [S] A5's README |
| 6. API key | only for picker A; restrict as in 3.3 | [T] P14 |
| 7. Note the project number | for `setAppId`, only for picker A | [T] A6 |
| 8. Test users | in "Testing" only listed test users can sign in, at most 100; tokens last 7 days | 100: [T] P4; "only listed" [M]; 7 days [S] |
| 9. Publish | set "In production". With only non-sensitive scopes no app verification is required | [T] P6 |
| 10. Brand verification | to show name and logo; 2 to 3 days; needs a verified domain | [T] P4, P5, P6 |
| Cost | none for `drive.file`. With a restricted scope: the yearly assessment of section 3.2 | [T] |

Test accounts: one free Gmail account and, better, also one Google Workspace account with a shared drive. A Workspace admin can block
outside apps, or limit Drive to trusted ones; an option there still lets people give access to files they pick
themselves [T P19]. A customer's admin may therefore have to allow the app.

Test files to make: Swedish locale with decimal comma, real and typed dates, merged header, hidden rows, a filter, a table with a
drop-down, an error cell, `0701234567`, a shared-drive file, an uploaded `.xlsx`, a shortcut.

Live checks that decide the design: (1) picker B with a web client; (2) reading a picked file the next day with a refreshed token;
(3) the error for a file that was not picked; (4) the separator, name and menu words of a CSV from a Swedish account; (5) whether
`changes.list` and `modifiedTime` react to recalculation.

## 7. Official descriptions and packages

| What | Where | Licence |
| --- | --- | --- |
| Sheets API v4 discovery, revision 20261216 | `https://sheets.googleapis.com/$discovery/rest?version=v4` [S] | none stated in the file |
| Drive API v3 discovery, revision 20261215 | `https://www.googleapis.com/discovery/v1/apis/drive/v3/rest` [S] | none stated in the file |
| Types for Node | npm `@googleapis/sheets` 18.3.0, `@googleapis/drive` 28.0.0 [S] | Apache-2.0 |
| Sign-in library | npm `google-auth-library` 11.4.1 [S] | Apache-2.0 |
| Picker component | npm `@googleworkspace/drive-picker-element` 0.7.3, `@googleworkspace/drive-picker-react` 0.2.0 [S] | Apache-2.0 |
| Picker types | npm `@types/google.picker` 0.0.52, made by the community (DefinitelyTyped) | MIT |

An OpenAPI file from Google was not looked for; the discovery files are the official form. Use all of these for shapes only: calls go through the gate.

## 8. Sources (all on 21 December 2026)

### Opened and read

| Id | Address |
| --- | --- |
| A1 | the two discovery files of section 7 (every [S] without an id) |
| A2 | `https://raw.githubusercontent.com/googleworkspace/drive-picker-element/main/packages/drive-picker-element/README.md`, and the package's source on npm |
| A3 | npm `google-auth-library` 11.4.1, file `oauth2client.js` |
| A4 | `https://raw.githubusercontent.com/googleapis/google-api-nodejs-client/main/README.md` |
| A5 | `https://raw.githubusercontent.com/googleworkspace/browser-samples/main/drive/picker/helloworld.html`, and that repository's `README.md` |
| A6 | npm `@types/google.picker` 0.0.52, `index.d.ts` (third party, so [T]) |
| P17 | `https://github.com/parthit/botrbac/pull/116` (third party, through a page reader) |
| P18 | `https://github.com/polhem-dev/polhem-oauth2/issues/52` (third party, through a page reader); also the search summary of `https://github.com/jegelstaff/formulize/issues/833` |

### Not reachable: known only from search summaries

The network settings refuse `developers.google.com` and `support.google.com`. The other pages here were not opened.

| Id | Page |
| --- | --- |
| P2 | developers.google.com/workspace/drive/api/guides/api-specific-auth |
| P3 | developers.google.com/workspace/sheets/api/scopes |
| P4 | support.google.com/cloud/answer/7454865, support.google.com/cloud/answer/9110914, developers.google.com/identity/protocols/oauth2/production-readiness/overview |
| P5 | developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification, …/brand-verification, support.google.com/cloud/answer/13464321 |
| P6 | support.google.com/cloud/answer/13463073 |
| P7 | developers.google.com/workspace/drive/picker/guides/desktop-mobile-picker |
| P8 | developers.google.com/workspace/drive/picker/guides/overview |
| P9 | developers.google.com/identity/protocols/oauth2, support.google.com/cloud/answer/15549945, developers.google.com/google-ads/api/docs/get-started/common-errors |
| P10 | developers.google.com/identity/protocols/oauth2/web-server, …/oauth2/resources/granular-permissions |
| P11 | developers.google.com/workspace/workspace-api-user-data-developer-policy, developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification |
| P12 | support.google.com/cloud/answer/13465431, support.google.com/cloud/answer/13463816, support.google.com/cloud/answer/13463817 |
| P13 | developers.google.com/health/app-verification (the price range; written for the Health API) |
| P14 | developers.google.com/workspace/drive/picker/guides/web-picker, …/web-picker-sample |
| P15 | developers.google.com/apps-script/guides/dialogs |
| P16 | developers.google.com/workspace/drive/picker/reference/picker.docsview.setenabledrives |
| P19 | knowledge.workspace.google.com/admin/apps/control-which-apps-access-google-workspace-data |
| P20 | thebricks.com/resources/guide-how-to-download-a-csv-file-from-google-sheets (third party) |
| P21 | support.google.com/docs/answer/49114?hl=sv |
| P22 | support.google.com/docs/answer/9331167?hl=sv |
| P23 | support.google.com/docs/answer/6000292?hl=sv (Android help); for formulas and active tab also a third-party guide |
| P24 | support.google.com/merchants/answer/160569?hl=sv |
| P25 | workspace.google.com/marketplace/app/sheettocsv/406510929267?hl=sv (third party's text) |
| P26 | docs.holistics.io/faqs/error-when-working-with-google-spreadsheet, community.latenode.com/t/29636 (third parties) |
| P27 | support.google.com/docs/thread/160652357 (forum) |
| P28 | support.google.com/docs/thread/372012974 (forum) |
| P29 | finformats.com/blog/convert-google-sheets-to-csv, csvtosheet.com, importbuilder.com, dataclean.to: summarised together, so which one says what is not certain (third parties) |
| P30 | omniapps.blog, puppyone.ai, thebricks.com against sheetsmagic.com (third parties) |
| P31 | discuss.google.dev/t/402266 (forum) |
| P32 | one of several GitHub threads on `drive.file` projects in one search answer; the summary did not say which |
| P33 | developers.google.com/workspace/drive/api/guides/ref-export-formats, developers.google.com/drive/api/guides/long-running-operations |
| P34 | support.google.com/drive/answer/37603 |
| P35 | developers.google.com/workspace/sheets/api/limits |
| P36 | github.com/martin-knap/mcp-google-sheets/pull/2, medium.com/google-cloud (article on merged cells) (third parties) |
| P37 | developers.google.com/workspace/sheets/api/guides/formats |
| P38 | developers.google.com/workspace/drive/api/guides/quotas, developers.google.com/workspace/guides/quota-pricing |
| P39 | developers.google.com/workspace/drive/api/guides/handle-errors |

To turn the [T] marks into [S], a person or a session with access should open P2, P3, P7, P8, P9, P14, P35 and P38 first.
