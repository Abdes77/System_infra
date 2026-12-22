# Microsoft Excel files in OneDrive and SharePoint (Microsoft Graph)

Facts for the read-only adapter, the header profile and the fake. Read on 21 December 2026.

Marks used for every fact:

- **[S]** read at source: opened on Microsoft's own documentation repository, package or code repository. Most of
  Microsoft's documentation pages are published from these repositories.
- **[M]** from memory, not checked.
- **[T]** second-hand: a search result's summary, or a third-party page. The page is named. The address was not opened.
- **[A]** our own advice or conclusion, drawn from the facts around it.

All example values are made up.

## In short

- **Download the file; do not use the workbook API.** Almost every workbook read (sheets, used range, table rows,
  sessions) lists only `Files.ReadWrite`, a write scope. Downloading through `/content` and reading the xlsx ourselves needs
  only `Files.Read`, and works for work and personal accounts. [S for the tables, A for the choice]
- **Ask for `Files.Read offline_access openid profile`, nothing wider.** In new Microsoft 365 tenants an ordinary user can no
  longer approve `Files.Read.All` or `Sites.Read.All`; `Files.Read` is not on that exclusion list. [S]
- **Microsoft has no equal to Google's `drive.file`.** The file picker shows one file, but the token can read everything the
  granted scope covers. We must limit ourselves to the picked file. [S for the scopes, A for the conclusion]
- **The gate needs a rule for download hosts.** `/content` answers 302 to another host: per tenant for work accounts, a
  changing sub-domain for personal ones. This is the same problem as M9 in part 40. [S for the redirect, A for the rest]
- **Publisher verification is needed in practice** (free, needs a verified Microsoft partner account). Without it most users
  outside our own tenant are sent to their administrator. No mandatory or yearly security assessment was found. [S]
- **There are no fixed headers and no row-level changes.** People type their own headers. A change shows only as "this file
  changed" (`cTag`), so we read the whole file again and compare rows. [S for `cTag`, A for the method]

## 1. Who uses it and what a small company keeps in it

This section is general knowledge, all [M].

| Topic | What to expect |
| --- | --- |
| Who | Companies with one to about twenty people, before their first CRM. Trades, consultants, shops, associations. |
| Where the file lives | OneDrive of one person (work or personal account), a SharePoint site or a Teams channel (its files are in SharePoint), or only on a computer. |
| What is in it | A customer list, a contact list, a price list, a list of quotes or jobs, a call list with notes, a newsletter list. |
| Shape | One header row, often not in row 1 (a title or logo above). Merged cells, blank rows, colour as meaning, sums at the bottom, several lists on one sheet, one sheet per year or per salesperson. |
| Company and person mixed | One row often holds both the company and one contact person. One row must then give two records. |
| File types | Mostly `.xlsx`; also `.xls` (old), `.xlsm` (macros), `.xlsb`, `.csv`, `.ods`. |

## 2. Export by hand

The easy way is to give us the `.xlsx` itself. CSV is only for people who already have one. [A]

### 2.1 Where to click

The Swedish support pages could not be opened. Do not print these names in our help text before somebody has looked at a
Swedish Excel. [A]

| Program | English path | Swedish path | Result | Mark |
| --- | --- | --- | --- | --- |
| Excel for the web, copy of the workbook | File > Save As > Download a Copy | Arkiv > Spara som > Ladda ned en kopia | The original `.xlsx` | Swedish path [T] support.office.com, "Spara en kopia av en arbetsbok på datorn"; English [M]. Newer versions may say Arkiv > Skapa en kopia > Ladda ned en kopia [M] |
| Excel for the web, one sheet as CSV | File > Export > Download this sheet as CSV | Swedish name not found | CSV of the active sheet only | [T] Microsoft 365 Insider blog, August 2024 |
| Excel for Windows or Mac | File > Save As (or Save a Copy), then the file type | Arkiv > Spara som (or Spara en kopia), then Filformat | The chosen type | [T] support.microsoft.com Swedish page on text files (Spara som, Filformat); the rest [M] |
| Excel desktop, alternative | File > Export > Change File Type | Arkiv > Exportera > Ändra filtyp | The chosen type | [M] |
| OneDrive or SharePoint in the browser | Select the file > Download | Markera filen > Ladda ned | The original file. Several files come as one zip | [M] |

### 2.2 File types

| Swedish name in the list | Extension | Encoding and form | Mark |
| --- | --- | --- | --- |
| Excel-arbetsbok | `.xlsx` | Zip with XML inside, UTF-8. All sheets, types and formats kept | [M] |
| Excel 97-2003-arbetsbok | `.xls` | Old binary form. `read-excel-file` answers `XLS_FILE_NOT_SUPPORTED` | Name [M]; error code [S] README of the package |
| CSV UTF-8 (kommaavgränsad) | `.csv` | UTF-8 **with** byte order mark (EF BB BF) | That the type exists (`xlCSVUTF8`, 62) [S]; Swedish name [T] third-party guide; mark at the start [M] |
| CSV (kommaavgränsad) | `.csv` | The code page of the computer's system locale: Windows-1252 on a Swedish Windows. No byte order mark | Swedish name [T] support.microsoft.com Swedish page; code page follows the system locale [S] VBA reference, `Workbook.SaveAs`; that Swedish means 1252 [M] |
| CSV (Macintosh), CSV (MS-DOS) | `.csv` | Old Mac code page; DOS code page (850 in Sweden) | Types exist (`xlCSVMac` 22, `xlCSVMSDOS` 24) [S]; code pages [M] |
| Unicode-text | `.txt` | UTF-16 little endian with mark, tab between fields | Type exists (`xlUnicodeText` 42) [S]; form [M] |
| Text (tabbavgränsad) | `.txt` | Tab, code page of the computer | Name [T] support.microsoft.com Swedish page; code page [S] as above |

A CSV from Excel for the web: the Insider blog says it "only supports the ASCII format" [T]. What happens to å, ä and ö, and
which separator is used there, was **not found**. Test it once with a Swedish account.

### 2.3 Separator, numbers and dates in CSV

| Topic | Fact | Mark |
| --- | --- | --- |
| Separator | Excel uses the list separator of the Windows regional settings, whatever the name "kommaavgränsad" says. With Swedish settings that is a semicolon | Rule [T] Microsoft Tech Community and support.microsoft.com; Swedish default [T] third-party guide |
| Same for CSV UTF-8 | Yes. Encoding and separator are independent | [T] third-party guides |
| Decimal sign | Swedish settings: comma, as in `1250,50`. This is why the separator cannot be a comma | [M] |
| Thousands sign | Swedish settings: a space, usually a non-breaking one (U+00A0), sometimes U+202F. Only when the cell format shows it | [M] |
| Values | CSV holds what the cell **shows**: rounded decimals, `1 250,50 kr`, `45 %`, and even `####` if a date column was too narrow | [M] |
| Dates | As shown in the cell. Swedish short form is `2026-12-21`. Also `21/12`, `21 dec`, `dec-26` | [M] |
| True and false | In the program's language: `SANT`, `FALSKT` | [M] |
| Error values | In the program's language: `#SAKNAS!`, `#VÄRDEFEL!`, `#REFERENS!` | [M] |
| Quotes | Double quotes round a field that holds the separator, a quote or a line break; a quote inside is doubled | [M] |
| Line ends | CR LF between rows; a line break inside a cell is a bare LF | [M] |
| Leading zeros, long numbers | Already lost in Excel if the cell was a number: `0701234567` became `701234567`; long numbers became `7,01235E+11` | [M] |

Rules for the reader [A]:

1. Look for a byte order mark. If none, try strict UTF-8; if that fails, read as Windows-1252.
2. Choose the separator by counting `;`, `,` and tab outside quotes over the first lines. A first line `sep=;` is an
   instruction to Excel, not data [M].
3. If the separator is `;`, expect a decimal comma, but decide per column.
4. A Swedish phone number of nine digits that starts with 7 has probably lost its zero. Propose the repair; do not do it
   silently.

### 2.4 Dates inside an xlsx

| Topic | Fact | Mark |
| --- | --- | --- |
| Storage | A date is a number (days) plus a date format on the cell. There is no date type, so a reader must look at the format | [S] README of `read-excel-file`; Microsoft's add-in guide says the same of serial numbers |
| Anchor | 1 January 2000 is 36526 in the 1900 system | [S] Office add-in guide, "Work with dates" |
| Two systems | 1900 and 1904. The same date is 1,462 higher in the 1900 system | [T] support.microsoft.com, "Date systems in Excel" |
| Which one | A property of the workbook. In the file: `date1904` on `workbookPr` in `xl/workbook.xml` | Property exists [S] VBA `Workbook.Date1904`; place in the file [M] |
| Default | Windows: 1900. Mac: Microsoft's pages **disagree**. "Date systems in Excel" says 1904, the troubleshooting page says newer Mac versions use 1900 | [T] both |
| Conversion | 1900: 30 December 1899 + n days, right for n of 61 and above. 1904: 1 January 1904 + n days | [M] |
| Known fault | The 1900 system counts a 29 February 1900 that never was, so numbers under 61 are one day off | [M] |
| Time | The fraction of the day. 0.5 is noon. No time zone is stored | Time zone [S] add-in guide; fraction [M] |
| Our example | 21 December 2026 is 46377 (1900) and 44915 (1904) | computed [A] |

`read-excel-file` 9.3 (section 13.2 of part 40) handles the 1904 system, and has a `detailed` option that gives a cell's
format [S]. Test both systems in TIMPR.

### 2.5 Headers

There are **no fixed column headers**. Whoever made the file typed them. They do not follow the account's language, and a
sheet can mix languages. A table without headers gets names such as `Kolumn1` in Swedish and `Column1` in English [M].

Headers to recognise in a first profile. This list is our suggestion, not from any source [A]:

| Meaning | Swedish | English |
| --- | --- | --- |
| Company | Företag, Företagsnamn, Bolag, Kund, Kundnamn, Firma, Organisation | Company, Company name, Customer, Account, Business |
| Full name | Namn, Kontakt, Kontaktperson, Er referens | Name, Full name, Contact, Contact person |
| First, last name | Förnamn; Efternamn | First name; Last name, Surname |
| E-mail | E-post, Epost, E-postadress, Mejl, Mail | Email, E-mail, Email address |
| Phone | Telefon, Tel, Tfn, Telefonnummer, Mobil, Mobilnummer | Phone, Tel, Telephone, Mobile, Cell |
| Address | Adress, Gatuadress, Postadress, Besöksadress | Address, Street |
| Postcode, city, country | Postnummer, Postnr; Ort, Stad, Postort; Land | Zip, Postcode; City, Town; Country |
| Organisation number | Orgnr, Org.nr, Organisationsnummer | Reg. no., Company number, VAT number |
| Website | Hemsida, Webbplats, Webb | Website, Web, URL |
| Title | Titel, Befattning, Roll | Title, Job title, Role |
| Note | Anteckning, Anteckningar, Kommentar, Övrigt, Info | Notes, Comment, Remarks |
| Group | Kategori, Typ, Grupp, Status, Tagg | Category, Type, Group, Status, Tag |
| Owner | Ansvarig, Säljare, Handläggare | Owner, Sales rep, Responsible |
| Last contact | Senast kontakt, Senaste kontakt, Kontaktad | Last contacted, Last contact |

"Kund" may mean a company or a person, and "Namn" too. Decide by the values and the neighbouring columns. [A]

### 2.6 What is left out

| Form | Left out | Mark |
| --- | --- | --- |
| CSV | All other sheets, formulas, formats, colours, comments, links behind text, choice lists, merged cells (only the first cell keeps its value) | Formulas, charts [T] support.microsoft.com; the rest [M] |
| xlsx | Nothing. Hidden rows, columns and sheets **are** in the file. Tell the person, since they may not know | [M] |
| xlsx values | A formula cell holds the last calculated value beside the formula. A file written by a program may have no such value | [M] |
| Protected | A file with an open-password, or encrypted by a sensitivity label, is not a zip any more. It cannot be read; ask for an open copy | [M] |

## 3. API for reading

### 3.1 OAuth 2

| Item | Value | Mark |
| --- | --- | --- |
| Flow | Authorization code with PKCE (`code_challenge_method=S256`). Microsoft recommends PKCE for all kinds of app; server apps also send a secret or a certificate | [S] |
| Authorize | `https://login.microsoftonline.com/{tenant}/oauth2/v2.0/authorize` | [S] |
| Token | `https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token` | [S] |
| Admin approval | `https://login.microsoftonline.com/{tenant}/v2.0/adminconsent` with `client_id`, `scope`, `redirect_uri`, `state`. Not with `common` | [S] |
| `{tenant}` | `common`: work, school and personal accounts. `organizations`: work and school only. `consumers`: personal only. Or a tenant id | [S] |
| Our choice | `common`, with the app registered for "Any Entra ID Tenant + Personal Microsoft accounts" (`AzureADandPersonalMicrosoftAccount`) | [A]; the names [S] |
| Scope form | Short (`Files.Read`) or full (`https://graph.microsoft.com/Files.Read`) | Full form [S]; short form [M] |
| Refresh token | Only if `offline_access` is asked for | [S] |
| Life of the code | About 1 minute | [S] |
| Life of the access token | Random between 60 and 90 minutes. Use `expires_in` | [S] |
| Life of the refresh token | 90 days for a server app and a member user; 24 hours if the redirect address is registered as type `spa`; 24 hours for a guest who signs in by e-mailed code | [S] page of 10 December 2026 |
| Personal accounts | That table does not name them | [S]; own lifetime **not found** |
| Rotation | Each use returns a new refresh token. The old one is not revoked. Store the new one, delete the old | [S] |
| Revocation | For server apps a password change by the user does not end it; a reset in the Microsoft 365 admin center, or "revoke sessions", does | [S] |
| Redirect address | Must be `https` (except localhost), match exactly, at most 256 characters. An app that takes personal accounts: at most 100 addresses and **no query part** | [S] |
| Revoking our own token | Microsoft has no token revocation address like Google's. Delete our copy; the person removes the app at `myapps.microsoft.com` or in the account's privacy page | [M] |

Errors worth handling:

| Code | Meaning | What we do [A] | Mark |
| --- | --- | --- | --- |
| `access_denied`, `AADSTS65004` | The person said no | Offer to try again, or to upload the file | [S] |
| `AADSTS65001` | Nobody has approved the app | Start sign-in again | [S] |
| `AADSTS90094` | An administrator must approve | Show the admin approval link, and offer upload | [S] |
| `AADSTS90095` | The same, with a request form | "Wait for your administrator" | [S] |
| `invalid_grant`, `AADSTS700082`, `AADSTS50173` | Refresh token expired or revoked | Ask the person to connect again | [S] |
| `interaction_required` | A further sign-in step is needed | Ask the person to connect again | [S] |

### 3.2 Scopes

All are delegated scopes: the app acts as the signed-in person and never sees more than that person.

| Scope | What it gives | Admin approval needed by definition | Personal accounts | User may approve in a new tenant | Mark |
| --- | --- | --- | --- | --- | --- |
| `Files.Read` | The signed-in user's files. For personal accounts also files shared with them | No | Yes | Yes (not on the exclusion list) | [S] |
| `Files.Read.All` | All files the user can reach, also shared ones and SharePoint | No | Yes | **No, excluded** | [S] |
| `Files.Read.Selected` (preview) | Files the user selects, for some hours. **Only for Office 365 file handlers**; "should not be used for directly calling Microsoft Graph APIs" | No | No | Not useful for us | [S] |
| `Files.SelectedOperations.Selected` | Only files on which somebody has granted **this app** a role | **Yes** | Not listed for them | No | [S] |
| `Sites.Read.All` | Documents and lists in all sites the user can reach | No | Pages disagree: the Graph reference says it can be approved for personal accounts, the OneDrive reference says Sites scopes are for work accounts only | **No, excluded** | [S] |
| `Sites.Selected` | Only sites on which somebody has granted this app a role | No (delegated), yes (application) | Not listed for them | Consent alone gives no access | [S] |
| `Files.ReadWrite` | Full access to the user's files | No | Yes | Yes, but it can write | [S] |
| `offline_access` | A refresh token | No | Not said on the page; used for them too [M] | Yes | [S] |
| `User.Read` | Sign-in and profile; for work accounts also the organisation's id, name and verified domains | No | Yes | Yes | [S] |

How the exclusion works: the setting "Let Microsoft manage your consent settings" is the default for a new tenant. Users may
approve any delegated scope that needs no administrator **except** a list which holds `Files.Read.All`,
`Files.ReadWrite.All`, `Sites.Read.All`, `Sites.ReadWrite.All`, `MailboxSettings.Read` and others. Microsoft changes the list
when it wants [S, page of 22 January 2026]. An older tenant, or one whose administrator chose otherwise, may allow more or
nothing at all [S].

The `*.Selected` scopes need three steps: approval in the tenant, a call that grants the app a role on the file or site, and a
token with the scope. Granting on a file needs `Sites.FullControl.All`, or an owner or full-control role higher up [S].
A small company will not do this [A].

There are no Google-like classes "sensitive" and "restricted". Microsoft's classes are: approvable by a user, needs an
administrator, and on the managed exclusion list [A, from the pages above].

### 3.3 Which scope each workbook read accepts

Read from the permission table of each call [S]. "RW only" means: least privileged `Files.ReadWrite`, higher privileged
"Not available", application permission "Not supported". `Files.Read` does not appear in those tables.

| Call (`GET` unless said; after `/me/drive/items/{id}/workbook`) | Work account | Personal account |
| --- | --- | --- |
| `/worksheets` | RW only | RW only |
| `/worksheets/{id or name}` | RW only | RW only |
| `/worksheets/{id}/usedRange` | RW only | **Not supported** |
| `/worksheets/{id}/range(address='A1:D50')` | RW only | RW only |
| `/worksheets/{id}/cell(row=0,column=0)` | RW only | Not supported |
| `/worksheets/{id}/tables` | RW only | RW only |
| `/tables` (page "workbook: list tables") | **`Files.Read`** | Not supported |
| `/tables` (page "List tables": same address, the two pages disagree) | `Files.ReadWrite` | Not supported |
| `/tables/{id}`, `/columns`, `/rows`, `/range`, `/headerRowRange`, `/dataBodyRange` | RW only | RW only |
| `/names` | RW only | RW only |
| `/worksheets/{id}/names` | Least `Files.ReadWrite`, but `Files.Read` and `Sites.Read.All` are listed too | `Files.Read` |
| `POST /createSession`, `/refreshSession`, `/closeSession` | RW only | Not supported |

- Microsoft's machine-readable permission file agrees: of all workbook paths, `Files.Read` is listed only for `/tables` (work)
  and for `/worksheets/{id}/names` [S].
- The pages **contradict each other**. The overview "Working with Excel in Microsoft Graph" says `Files.Read` is enough "for
  read actions" [S]. No statement was found that `Files.Read` is refused in practice. One third-party guide says a write scope
  is needed even to read, because Graph opens an Excel session [T].
- Personal accounts: the overview says workbooks in consumer OneDrive are **not supported** [S], while many tables list them
  [S]. Developers report `401 FileOpenUserUnauthorized` there [T, Microsoft Q&A].

**Conclusion [A].** By the published tables a read-only app cannot list sheets or read cells through the workbook API. It may
work with `Files.Read`, but we would build on something Microsoft does not promise, and not at all for personal accounts.
Our rule is to ask for read scopes only, so the adapter downloads the file.

| | `/content` and our own reader | Workbook API |
| --- | --- | --- |
| Scope | `Files.Read` | `Files.ReadWrite` |
| Personal accounts | Yes | Not supported |
| Host | A second, varying host after the redirect | Only `graph.microsoft.com` |
| Calls | One or two per file | Many, with sessions and paging |
| `.xlsm`, `.xls`, `.csv` | All can be downloaded; our reader takes `.xlsx` and `.csv` | Open XML only; `.xls` is refused |
| Formula values | The last saved ones | Calculated by Excel |
| Risk of changing the file | None | A call without a session is saved to the file |

The one thing the workbook API does better is the single host. That does not outweigh a write scope. [A]

### 3.4 Hosts

| Host | Used for | From where | Mark |
| --- | --- | --- | --- |
| `login.microsoftonline.com` | Sign-in and tokens | Browser and server | [S] |
| `graph.microsoft.com` | All Graph calls, version `v1.0` | Server | [S] |
| `{tenant}-my.sharepoint.com` | Download of work OneDrive files; picker page | Server; browser | As picker address [S]; as download host [M] |
| `{tenant}.sharepoint.com` | Download of SharePoint and Teams files; picker page | Server; browser | As picker address [S]; as download host [T] search result, path `/_layouts/15/download.aspx` |
| `*.files.1drv.com` | Download of personal files, in Microsoft's examples | Server | [S] |
| `my.microsoftpersonalcontent.com` | Download of personal files, as seen now | Server | [T] several public GitHub projects and a Microsoft Q&A post |
| `onedrive.live.com` | Picker for personal accounts (`/picker`) | Browser | [S] |

Microsoft gives **no list** of download hosts in the pages read. For the gate [A]:

- Allow the two fixed hosts, plus these endings for a download only: `.sharepoint.com`, `.files.1drv.com`,
  `my.microsoftpersonalcontent.com`. Require `https`, compare on a label boundary, allow `GET` only.
- Do not follow the redirect automatically. Take `Location` from Graph's own 302, check the host, then fetch.
- **Never send our `Authorization` header to the second host.** The address is already signed; Microsoft says the header is not
  needed [S].
- Never log that address: whoever has it can read the file until it expires.
- Tighter: read the tenant's host once from the drive's `webUrl` and store it with the connection. That the download host
  equals it is [M]; check it live.
- Records of refused hosts must reach us, since Microsoft can change them.

National clouds (US government, China) have other hosts [S]. Leave them out [A].

### 3.5 Calls the adapter needs

All relative to `https://graph.microsoft.com/v1.0`. Least scope `Files.Read` for each, work and personal, unless said. [S]

| Step | Call | Notes |
| --- | --- | --- |
| Who and where | `GET /me/drive` | `driveType`, for example `business`, tells work from personal (`personal` [M]) |
| List a folder | `GET /me/drive/root/children`, `GET /me/drive/items/{id}/children` | `$select`, `$top`, `$orderby`, `$expand`, `$skipToken`; follow `@odata.nextLink` |
| Search | `GET /me/drive/root/search(q='kund')` | Looks in name, metadata and content; `$select`, `$top`, `$orderby`, `$skipToken`. Not for `Sites.Selected` as application permission |
| One file | `GET /drives/{driveId}/items/{itemId}` | See the fields below |
| Download | `GET /drives/{driveId}/items/{itemId}/content` | `302` with `Location`. Header `if-none-match` with the eTag or cTag gives `304` if unchanged |
| From a link | `GET /shares/{u!encoded link}/driveItem/content` | Least `Files.Read`. But `/shares/{id}` and `/shares/{id}/driveItem` list `Files.ReadWrite`, so no name or cTag that way |
| Convert | `GET .../content?format=pdf` | No xlsx or csv target; at most 2 MB. Not useful |

Do **not** build on `GET /me/drive/sharedWithMe` or `GET /me/drive/recent`. Both are deprecated and were to stop returning
data after November 2026 [S]. There is no replacement in the pages read; the picker shows shared and recent files.

Shared files and sites with `Files.Read`: the table for `/drives/{id}/items/{id}/content` lists `Files.Read`, and the picker
guide says it is enough to read from SharePoint sites. The `sharedWithMe` page says shared items need one of the `*.All`
scopes [S, they disagree]. Test a file in a SharePoint site and a file shared by a colleague before promising either [A].
If they fail, tell the person to copy the file to their own OneDrive, or to upload it [A].

Fields of a file (`driveItem`) that we use [S]:

| Field | Type | Use |
| --- | --- | --- |
| `id` | text | Stays the same when the file is renamed or moved. Key of the source |
| `parentReference.driveId` | text | Needed with `id` |
| `name` | text | Shown; extension check |
| `size` | whole number, bytes | Check against our cap before the download |
| `file.mimeType`, `file.hashes` | text, object | `file` is missing on folders |
| `lastModifiedDateTime` | time with zone | Shown |
| `lastModifiedBy` | object | Do not store |
| `eTag` | text | Changes when content **or** metadata changes |
| `cTag` | text | Changes only when the **content** changes. Not on folders |
| `webUrl` | text | "Open in Excel" |
| `remoteItem` | object | The item lives in another drive; use the ids inside it |
| `package`, `malware`, `deleted` | object | Skip such items |
| `@microsoft.graph.downloadUrl` | text | Same address as the redirect of `/content`. No sign-in needed |

- Life of the download address: "might expire within minutes" on one page, 1 hour on another [S, they disagree]. Use it at once.
- `Range: bytes=...` works on the download address, not on `/content`; if it cannot be served, a `200` with the whole file may
  come back [S].
- Some projects report that `@microsoft.graph.downloadUrl` is missing when `$select` is used, though Microsoft's page shows
  exactly that [T]. So use `/content` and read `Location` [A].
- Files opened by somebody are downloaded as last saved [M].

### 3.6 Workbook API, for completeness and for a fake

Not used by the adapter. Facts are [S] unless marked.

| Topic | Fact |
| --- | --- |
| Formats | Only Office Open XML files. `.xls` is not supported |
| Sheet | `id` (stays on rename or move), `name`, `position` (from 0), `visibility`: `Visible`, `Hidden`, `VeryHidden`. The id has braces: write them as `%7B` and `%7D` |
| Used range | `usedRange` or `usedRange(valuesOnly=true)`; the second ignores cells that only have a format |
| Range | `address`, `rowCount`, `columnCount`, `rowIndex`, `columnIndex`, `cellCount`, `hidden`, `values`, `text`, `numberFormat`, `valueTypes`, `formulas`, `formulasLocal` |
| `values` | Raw text, number or true/false. An error cell gives the error text. A blank gives `""`. A date gives its serial number [M] |
| `text` | As shown, but never `####` |
| `valueTypes` | `Unknown`, `Empty`, `String`, `Integer`, `Double`, `Boolean`, `Error`. There is no date type: use `numberFormat` |
| Table | `id` (stays on rename), `name`, `showHeaders`, `showTotals`. Column: `id`, `index`, `name`, `values`. Row: `index`, `values`; a row has no lasting id |
| Paging | Only lists have it. For rows Microsoft advises `$top` and `$skip`; the description also allows `@odata.nextLink`. A range is not paged: ask for smaller addresses |
| Range limit | Over 5 million cells some fields come back `null`. A whole column such as `A:C` gives `null` for all cell fields |
| Answer size | No figure for Graph; "read in smaller ranges". The 5 MB limit that is often quoted is for add-ins in Excel on the web |
| File size | No figure in the Graph pages: **not found**. Too large a file gives `unsupportedWorkbook`. For opening in the browser, support pages say 100 MB in one place and 10 MB in another [T] |
| Session | `POST createSession` with `persistChanges`. `false`: a temporary copy, nothing saved. Without a session, changes **are** saved. Header `workbook-session-id` |
| Session life | About 5 minutes idle if persistent, about 7 if not. An expired one gives `404` |
| Slow opening | Header `Prefer: respond-async` gives `202` and `Location`. Ask about every 30 seconds. States: `notStarted`, `running`, `succeeded`, `failed` |
| Parallel calls | Microsoft advises one call at a time per workbook |

### 3.7 Changes since a time

| Way | How | Mark |
| --- | --- | --- |
| One file (ours) | Send `GET /drives/{d}/items/{i}` and compare `cTag`; if it changed, download again | `cTag` meaning [S], method [A] |
| The same in one call | `GET .../content` with `if-none-match: {cTag}`; `304` means unchanged | [S] |
| Whole drive | `GET /me/drive/root/delta`; follow `@odata.nextLink`, keep `@odata.deltaLink`. `token=latest` starts from now | [S] |
| Delta, limits | Gives files, not rows. In OneDrive for Business it leaves out `cTag`. `410 Gone` means start over. Life of the token for files: not stated | [S] |
| Rows | **There is no row-level change and no row id.** Read all rows, compare | [S] that none is offered, [A] |

Delta would list every file of the person. We have no need to know them, so use the first way. [A]

Row key for later runs [A]: a column the person points out (customer number, e-mail, organisation number); if none, a hash of the
row's normalised values. Never the row number: sorting changes it. A row that is gone means "not in the file any more", not
"delete".

Adapter contract: the cursor is `{ cTag, sheet, nextRow }`. If the `cTag` changes between two pages, start the file again. [A]

### 3.8 Limits

| Limit | Value | Mark |
| --- | --- | --- |
| Graph, all calls | 130,000 requests per 10 seconds per app, over all tenants | [S] |
| Excel service (workbook calls) | 5,000 per 10 seconds per app; 1,500 per 10 seconds per app and tenant | [S] |
| Files, per user | 3,000 requests per 5 minutes; 100 GB out per hour | [S] |
| Files, per app and tenant (up to 1,000 licences) | 1,250 resource units per minute; 1,200,000 per day | [S] |
| Cost in units | One item 1, download 1, delta with token 1, list or search 2, permissions 5 | [S]; "multi-item query" read as search too [A] |
| Personal accounts | **Not found**. Pace by the answers | |

When hit [S]:

| Status | Header | Body |
| --- | --- | --- |
| `429` | `Retry-After` in seconds | `error.code` is `TooManyRequests`, with `error.message` and `error.innerError` |
| `503` | `Retry-After` in seconds | Service busy, or the app is blocked for ignoring limits |
| `429` from the workbook API | `Retry-After` often, not always | Inner code `tooManyRequestsUncategorized` |

- A refused call counts too. Wait the full `Retry-After`. Without the header, wait longer each time [S].
- Do not count on `RateLimit` headers. The same page recommends them and says SharePoint Online does not send them [S].
- Microsoft asks for a user agent of the form `ISV|CompanyName|AppName/Version`; such traffic is served first [S].
- An import of one file is some 5 calls. Limits matter only for many tenants at the same second. [A]

General error body: `{ "error": { "code", "message", "innerError" } }` [S].

| Status | Read as [A] |
| --- | --- |
| `401` | Refresh the token once, then ask the person to connect again |
| `403` | No right to the file, or a tenant rule blocks it: say so, offer upload |
| `404` | File deleted, or no longer shared |
| `410` | Delta token too old: start over |
| `423` | File locked [M]: try later |

### 3.9 The file picker (version 8)

A page of Microsoft's, shown in a pop-up or frame, that talks to our page by messages. [S unless marked]

| Topic | Fact |
| --- | --- |
| Address, work accounts | `POST {baseUrl}/_layouts/15/FilePicker.aspx`, with `baseUrl` either `https://{tenant}-my.sharepoint.com` or a site such as `https://{tenant}.sharepoint.com/sites/{site}` |
| Address, personal accounts | `baseUrl` is `https://onedrive.live.com/picker`, authority `https://login.microsoftonline.com/consumers` |
| Options | `sdk: "8.0"`, `entry` (OneDrive **or** SharePoint, not both), `authentication: {}`, `messaging` (our origin and a channel id) |
| Useful options | `typesAndSources.filters: [".xlsx", ".csv"]`, `typesAndSources.mode: "files"`, `selection.mode: "single"`, query `locale` (Swedish is `sv-se` [M]) |
| Token, work accounts | For the **SharePoint** resource, not Graph: scope `{baseUrl}/.default`. A Graph token cannot be reused. The picker asks for tokens by the command `authenticate` |
| Token, personal accounts | Scope `OneDrive.ReadOnly`; in the registration one selects `Files.Read` |
| Registration | Its own platform entry "Single-page application". The guide ticks access tokens and ID tokens |
| Permissions | At least SharePoint `MyFiles.Read` **or** Graph `Files.Read` for OneDrive and for sites; SharePoint `AllSites.Read` is the wider choice for sites; Teams channels also need `ChannelSettings.Read.All` |
| Guide's setup step | Lists more than that: `Files.Read.All`, `Sites.Read.All`, `User.Read`, `AllSites.Read`, `MyFiles.Read`. Take the smaller set of the table [A] |
| Answer | Always `id`, `parentReference.driveId` and `@sharePoint.endpoint`. A download address too, if `commands.pick.select.urls.download` is set |
| Finding `{tenant}` | From `webUrl` of `GET /me/drive` [M] |

**What it limits:** what the person sees and clicks: file types, one or many, where it starts.
**What it does not limit:** the token. The picker works with delegated permissions, and after the pick our app can still read
all that the scope covers. Picking gives the app no new right to a file either. Security researchers criticised exactly this in
2025 [T, Oasis Security, through several news pages].

**Equal to Google's `drive.file`?** No. [A, from these facts]

| Candidate | Why it is not the same |
| --- | --- |
| `Files.Read.Selected` | Sounds right, but is a preview for file handlers inside OneDrive, and not for direct Graph calls |
| `Files.SelectedOperations.Selected`, `Sites.Selected` | Real limits, but need an administrator or a second app with full control to grant the role. Not triggered by a pick |
| `Files.ReadWrite.AppFolder` | Only the app's own folder, and it can write |

Use of the picker [A]:

1. The server never calls `@sharePoint.endpoint`. It takes `driveId` and `id` and calls Graph.
2. Store only the picked `driveId` and `id`, and let the adapter's `file` call refuse any other. That is our own limit, and we
   should say it on the connect page.
3. A picker needs a second token for a second resource in the browser. A plain list of our own (search plus folders through
   Graph) needs none of it. Start with that; no screen is built in part 40 before the mockups anyway.
4. The most private way needs no connection at all: the person uploads the file. Always offer it first for a one-time import.

## 4. Settings worth bringing over

| Setting | Where | Bring over? | Mark |
| --- | --- | --- | --- |
| Company name, verified domains | `GET /organization` with `User.Read`; work accounts only | Yes, as a proposal, if `User.Read` is asked for anyway. Not worth a scope of its own | Fields [S], choice [A] |
| Language, time zone, date form | `GET /me/mailboxSettings`, scope `MailboxSettings.Read` | No: an extra scope, and on the exclusion list | [S], choice [A] |
| Choice lists | Data validation in the sheet's XML (`dataValidations`) | Yes: options of a choice field. A list may point to a range on another sheet | [M] |
| Column types | Number format of the cells | Yes: date, money and its currency, percent, text | [M] |
| Tables and names | `xl/tables/*.xml` (name, address, column names) | Yes: a table gives a sure header row | [M] |
| Sheet names | `xl/workbook.xml` | Yes: may be a category or a year. Ask | [M] |
| Colours, conditional formats | Styles | No. List in the report "colour is not imported" | [A] |
| Formulas | Cells | Never evaluated; the saved value is used. List the columns | [A], part 40 M14 |
| Comments, notes in cells | `xl/comments*.xml` | Only listed at first; may become a `note` | [M], choice [A] |
| Who the file is shared with | `permissions` of the item | No: roles are never imported | [A] |

## 5. Mapping to the CRM template

Headers are free, so the source column names a meaning (section 2.5). All of this is advice [A]; the field keys are those of
`templates/crm/objects`.

| Meaning in the sheet | Record type and field | Note |
| --- | --- | --- |
| Company | `company.name` | Required. A row without it makes no company |
| Website | `company.website` | Add `https://` if missing |
| Company phone, e-mail | `company.phone`, `company.email` | If the row has no person, phone and e-mail go here |
| Industry, size | `company.industry`, `company.size` | Choices. Unknown values become a proposal or `other` |
| Address, postcode, city, country | `company.address` | One long text; join the columns with line breaks |
| First, last name | `contact.first_name`, `contact.last_name` | Only `last_name` is required |
| Full name | the same two | Last word is the last name; mark for review: `Eva Lind Berg` is unclear. `Berg, Eva` is turned round |
| Only one name | the same two | Row is an issue in the preview, or it becomes a `lead` |
| E-mail | `contact.email` | One only. Of `a@example.com; b@example.com` the first is kept |
| Phone, mobile | `contact.phone` | One only. Mobile first; the other has no home |
| Title | `contact.job_title` | |
| Company of the person | `contact.company` | Reference, found by name within the run |
| Group, category, tag | `contact.tags` | Split on `,` and `;`. New values become proposed options |
| Last contact | `contact.last_contacted` | Date without time: use the workspace's time zone, store UTC |
| Owner, salesperson | `company.owner`, `contact.owner`, `deal.owner` | A name in a cell: match to a user or propose an invitation |
| Notes column | `note.body` with `note.company` or `note.contact` | One note per filled cell. Author is the person who imports |
| Name only, not yet a customer | `lead.name`, `lead.email`, `lead.phone` | When the sheet is a list of prospects |
| Quote or job with a sum | `deal.name`, `deal.amount`, `deal.stage`, `deal.expected_close`, `deal.company`, `deal.contact` | Money in minor units with a currency from the format or the workspace |
| Call log | `interaction.kind`, `interaction.subject`, `interaction.happened_at`, `interaction.body` | Subject and time are required. If missing, make a `note` |
| To-do column | `task.title`, `task.due`, `task.contact` | |

No home in the template (propose a new field, or put in a note, and say so in the preview):

- on a contact: address, birthday, photo, second e-mail, second phone, personal identity number, social media links;
- on a company: organisation number, VAT number, customer number, second phone, invoice address, payment terms, discount,
  language, status such as active or former;
- anything told by colour, order or an empty row.

A Swedish personal identity number (personnummer) should not be imported by default. Detect the form and ask. [A]

## 6. What the platform's owner must do before a live test

| Step | Detail | Mark |
| --- | --- | --- |
| 1. A Microsoft Entra tenant with a work account | An app registered with a personal Microsoft account can never be publisher verified | [S] |
| | The guides ask for an Azure account with a subscription, and point to a free one | [S] |
| 2. App registration | Entra admin center (`entra.microsoft.com`) > Entra ID > App registrations > New registration. Account type "Any Entra ID Tenant + Personal Microsoft accounts" | [S] |
| 3. Redirect address | Platform **Web**, not single-page: otherwise refresh tokens last 24 hours. No query part | [S] |
| 4. Secret or certificate | Microsoft recommends a certificate. A secret lasts at most 24 months in the portal, so plan the change | First [S], second [M] |
| 5. API permissions | Microsoft Graph, delegated: `Files.Read`, `offline_access`, `openid`, `profile` | [A] |
| 6. Consent screen | Name, logo, publisher domain, home page, terms, privacy statement, under "Branding & properties" | Page name and publisher domain [S], the rest [M] |
| 7. Publisher verification | See below | [S] |
| 8. Separate registration for tests | Microsoft advises it | [S] |

**Publisher verification [S].** Free, no licence, done "in minutes" once these are in place:

- a Microsoft AI Cloud Partner Program account that has passed its own verification; its global account id, not a location's;
- the app's tenant linked to that partner account;
- a publisher domain that is not `*.onmicrosoft.com`, and that matches the e-mail domain used for the partner account, or is a
  verified domain of the tenant;
- a person with rights in both places, signed in with a second factor.

Time for the partner account's own check: not found. Start early. [A]

**Without it [S].** Apps registered after 8 November 2020 that ask for more than basic sign-in are treated as risky in other
tenants. The user sees that an administrator must approve (`AADSTS90094`). This "step-up" is on by default. `Files.Read` is more
than basic sign-in [A]. It works in our own tenant. For personal accounts the pages say nothing; an "unverified" label is
expected [M].

**Security assessment.** None that is mandatory was found, and no yearly one, for any of these scopes. Publisher
Attestation and Microsoft 365 App Certification are described as complementary programmes [S]; we read that as voluntary
[A]. Both are described as free of charge and renewed
yearly [T, Microsoft Learn, through search]. Compare Google, where restricted scopes bring a yearly assessment [M].

**Cost.** Registration: free [M]. Verification: free [S]. The Graph file calls here: no charge found; the metered services are
others [M].

**Test accounts:**

| Need | How | Mark |
| --- | --- | --- |
| Personal account | A free Microsoft account with OneDrive | [M] |
| Work account, free | Microsoft 365 Developer Program: an E5 sandbox with 25 licences, up to 90 days. **Joining is open, the sandbox is not.** It needs a Visual Studio Professional or Enterprise *standard* subscription, the ISV Success Program or an eligible partner level, or a Premier or Unified Support contract | [S], pages of September and December 2026 |
| Same, new demand | A billing account must be linked. It is not charged. Old free sandboxes are being retired | [S] |
| Work account, sure way | One paid Microsoft 365 Business licence with OneDrive and SharePoint, by the month. Price not checked | [M] |
| Second tenant | Needed to see the approval screen as a customer does. A new empty tenant has the managed consent setting | First [A], second [S] |

An ordinary Entra tenant without Microsoft 365 has no OneDrive, so it cannot test files [M].

**What to check live** (list for the connector step):

1. `Files.Read` on: own OneDrive file, file in a SharePoint site, file shared by a colleague, personal account.
2. The host in `Location` for each of the four, and whether it equals the host of `webUrl`.
3. Whether a normal user in a new tenant can approve, before and after publisher verification.
4. How long a refresh token of a personal account lives.
5. `cTag` after a rename, after opening without a change, and after an edit.
6. A CSV from Excel for the web with å, ä, ö: encoding and separator.
7. The Swedish menu names of section 2.1.

## 7. Official SDK, OpenAPI and descriptions

For reading shapes only. All calls go through our gate.

| What | Where | Licence | Mark |
| --- | --- | --- | --- |
| Types for TypeScript | npm `@microsoft/microsoft-graph-types` 2.43.1 | MIT | [S] |
| JavaScript client | npm `@microsoft/microsoft-graph-client` 3.1.0, repository `microsoftgraph/msgraph-sdk-javascript` | MIT | [S] |
| New TypeScript client | npm `@microsoft/msgraph-sdk` 1.0.0-preview.97, repository `microsoftgraph/msgraph-sdk-typescript` | MIT | [S] |
| Sign-in library | npm `@azure/msal-node` 7.2.5. Not needed: OAuth 2 exists already | MIT | [S], remark [A] |
| OpenAPI, whole Graph | `microsoftgraph/msgraph-metadata`, file `openapi/v1.0/openapi.yaml`, about 45 MB. Paths begin with `/drives/{drive-id}/items/{driveItem-id}/workbook` | MIT | [S] |
| Permission per call | `microsoftgraph/microsoft-graph-devx-content`, file `permissions/new/permissions.json` | MIT | [S] |
| Documentation text | `microsoftgraph/microsoft-graph-docs-contrib` | Text CC BY 4.0, code samples MIT | [S] |
| Picker samples | `OneDrive/samples` | MIT | [S] |

For the fake [A]: the token call; `/me/drive`; children and search in two pages with `@odata.nextLink`; one item with `cTag`;
`/content` with 302 to a second fake host, which must fail the test if it receives an `Authorization` header; 304; 429 with
`Retry-After`; 401; 403; 404; and a redirect to a host that is not allowed.

## 8. Sources

### Read, 21 December 2026

Microsoft Graph documentation, `https://raw.githubusercontent.com/microsoftgraph/microsoft-graph-docs-contrib/main/`:

- `api-reference/v1.0/resources/`: excel.md, workbook.md, workbookworksheet.md, workbooktable.md, workbooktablecolumn.md,
  workbooktablerow.md, workbookrange.md, workbooksessioninfo.md, driveitem.md, file.md, onedrive.md
- `api-reference/v1.0/api/`: workbook-list-worksheets.md, worksheet-list.md, worksheet-get.md, worksheet-usedrange.md,
  worksheet-range.md, worksheet-cell.md, worksheet-list-tables.md, worksheet-list-names.md, workbook-list-tables.md, table-list.md, table-get.md,
  table-list-columns.md, table-list-rows.md, tablecolumn-list.md, tablerow-list.md, table-range.md, table-headerrowrange.md,
  table-databodyrange.md, workbook-list-names.md, workbook-createsession.md, workbook-refreshsession.md,
  workbook-closesession.md, driveitem-get.md, driveitem-get-content.md, driveitem-get-content-format.md,
  driveitem-list-children.md, driveitem-search.md, driveitem-delta.md, drive-get.md, drive-recent.md, drive-sharedwithme.md,
  shares-get.md, user-get-mailboxsettings.md (of several only the permission table)
- `api-reference/v1.0/includes/permissions/`: the permission table of each call above
- `concepts/`: permissions-reference.md, permissions-selected-overview.md, throttling.md, throttling-limits.md,
  workbook-best-practice.md, workbook-error-codes.md, workbook-error-handling.md, excel-concept-overview.md, paging.md,
  delta-query-overview.md, onedrive-addressing-driveitems.md, deployments.md
- the notes included in permissions-reference.md for files.read, files.read.selected, offline_access, user.read,
  mailboxsettings.read; `includes/throttling-excel.md`, `includes/throttling-files-and-lists.md`; LICENSE, LICENSE-CODE

Microsoft Entra documentation, `https://raw.githubusercontent.com/MicrosoftDocs/entra-docs/main/docs/`:

- `identity-platform/`: v2-oauth2-auth-code-flow.md, v2-protocols.md, refresh-tokens.md, access-tokens.md,
  configurable-token-lifetimes.md, scopes-oidc.md, v2-admin-consent.md, supported-accounts-validation.md, reply-url.md,
  publisher-verification-overview.md, mark-app-as-publisher-verified.md, quickstart-register-app.md,
  quickstart-create-new-tenant.md, test-setup-environment.md, reference-error-codes.md (parts of the longer ones)
- `identity/enterprise-apps/`: configure-user-consent.md, manage-app-consent-policies.md,
  configure-risk-based-step-up-consent.md

OneDrive, SharePoint, Office, under `https://raw.githubusercontent.com/`:

- `OneDrive/onedrive-api-docs/live/docs/`: controls/file-pickers/index.md, controls/file-pickers/v8-schema.md,
  rest-api/concepts/permissions_reference.md (dated 2017), rest-api/concepts/scan-guidance.md, file-handlers/index.md
- `OneDrive/samples/master/`: README.md, LICENSE
- `SharePoint/sp-dev-docs/main/docs/general-development/how-to-avoid-getting-throttled-or-blocked-in-sharepoint-online.md`
- `OfficeDev/office-dev-program-docs/main/docs/`: microsoft-365-developer-program.md,
  microsoft-365-developer-program-get-started.md, microsoft-365-developer-program-faq.yml, join-with-visual-studio.md,
  legacy-subscription-retirement-faq.md
- `OfficeDev/office-js-docs-pr/main/docs/`: concepts/resource-limits-and-performance-optimization.md, excel/performance.md,
  excel/excel-add-ins-ranges-dates.md
- `MicrosoftDocs/VBA-Docs/main/api/`: Excel.XlFileFormat.md, Excel.Workbook.SaveAs.md, Excel.Workbook.Date1904.md
- `microsoftgraph/msgraph-metadata/master/`: README.md, LICENSE, openapi/v1.0/openapi.yaml (the workbook part)
- `microsoftgraph/microsoft-graph-devx-content/master/`: LICENSE, permissions/new/permissions.json (the file and workbook paths)
- `microsoftgraph/msgraph-sdk-javascript`: LICENSE

npm registry (`https://registry.npmjs.org/`): `@microsoft/microsoft-graph-client`, `@microsoft/microsoft-graph-types`,
`@microsoft/msgraph-sdk`, `@azure/msal-node`, `read-excel-file` (with its README and change log)

### Second-hand only: a search summary was read, the page was not opened

- support.office.com, Swedish: "Spara en kopia av en arbetsbok på datorn"
- support.microsoft.com, Swedish: "Importera eller exportera textfiler (.txt eller .csv)"
- support.microsoft.com: "Date systems in Excel"; "File size limits for workbooks in SharePoint"; "Excel formatting and features
  that are not transferred to other file formats"
- learn.microsoft.com: "Differences between the 1900 and the 1904 date system in Excel"; Microsoft 365 App Certification and
  Publisher Attestation; Microsoft Q&A questions 5835926, 1691489, 1644987 and 1694139 (workbook API and personal accounts)
- techcommunity.microsoft.com: "Export to CSV in Excel for the web"; a thread on the semicolon in CSV UTF-8
- github.com: FreeshardBase/files issue 202 and pull request 249; caseke/MDVaultSync pull request 5 (download hosts)
- cybersecuritynews.com and others on the picker report of Oasis Security; anythingmcp.com on Excel scopes; svenskoffertpartner.se
  and wisepim.com on Swedish CSV

### Could not be reached

- `learn.microsoft.com`, `support.microsoft.com`, `techcommunity.microsoft.com`: refused by the network settings of this session.
  So the Swedish file-format page ("Filformat som stöds i Excel"), the Swedish menu names, the date-system page and the
  certification guide were not opened.
- The repository copy of the Microsoft 365 App Certification guide: address not found.
- The live services were not called; nothing here was tried with an account.
