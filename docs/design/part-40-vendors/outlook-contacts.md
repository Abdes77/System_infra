# Outlook contacts (Microsoft Graph)

Research for "switching in" (`docs/design/part-40.md`). Date of all reading: 21 December 2026.

Marks: **[S]** read at source (Microsoft's own docs repository, metadata file or package). **[T]** second-hand: a third party's page or code, or a search tool's summary of a page that could not be opened (this includes every `support.microsoft.com` page). **[M]** from memory, not checked. A mark in a table's last column covers the whole row.

## In short

- **Ask for `Contacts.Read`, `User.Read`, `offline_access` and nothing more.** None of them needs admin consent, and all work for personal and work accounts. [S]
- **Any wider scope can stop the customer.** Microsoft's managed consent policy, the default in a new tenant, blocks users from consenting to `MailboxSettings.Read` (category colours), `People.Read` and `Contacts.Read.Shared`. The permissions reference still says "admin consent: No" for all three. [S]
- **Publisher verification is in practice needed for work accounts.** Users in other tenants cannot consent to a new multi-tenant app that is not verified. Verification is free. No yearly security assessment was found for these scopes. [S]
- **`GET /me/contacts` reads the default folder only.** Walk `/me/contactFolders` and every `childFolders` as well, and treat the default folder as a separate entry. Changes come from one delta link per folder. [S]
- **Contact groups can now be read.** `GET /me/distributionLists` is in v1.0 (pages dated October 2026) and needs only `Contacts.Read`. Older advice says it is impossible. [S]
- **There are two CSV forms.** Classic Outlook writes 92 columns, with headers in the program's language, and has Categories. The web form has 61 columns and no Categories. Both header lists are in section 2, but second-hand: check them against one real export of each. [T]

## 1. Who uses it and what a small company keeps in it

Outlook contacts are personal: they sit in one person's mailbox, in folders. Microsoft calls the feature "personal contacts". [S] A small company without a CRM often has its customers in the owner's mailbox, perhaps in a folder named "Customers", with categories as labels. [M]

| Place | What it is | Read with | Mark |
|---|---|---|---|
| Contacts folder and its subfolders | People the user saved | `Contacts.Read` | [S] |
| Contact group ("contact list", personal distribution list) | Named list of recipients | `Contacts.Read` | [S] |
| Another user's shared folder | Same data in a colleague's mailbox | `Contacts.Read.Shared`, work accounts only | [S] |
| Organizational contacts (`GET /contacts`) | Outside people the admin keeps in the directory. Not a user's contacts | `OrgContact.Read.All`, admin consent | [S] |
| People (`GET /me/people`) | A ranked guess from mail, directory and contacts. Not an address book | `People.Read` | [S] |
| Contacts in a local .pst file or a POP/IMAP account in classic Outlook | Only on that computer, so not in Graph: take the CSV | none | [M] |

The API reaches the primary mailbox and shared mailboxes in Exchange Online. It does not reach archive mailboxes. Mailboxes on a company's own Exchange server stopped being reachable in July 2023. [S]

## 2. Export by hand

### 2.1 Where to click

| Program | Clicks | File | Mark |
|---|---|---|---|
| Outlook on the web, Outlook.com | People > Manage contacts > Export contacts > "All contacts" or one folder > Export | `.csv` in the browser's Downloads folder. One guide names it `contacts.csv` | [T] support.microsoft.com, other guides |
| New Outlook for Windows | People > Export contacts in the ribbon > choose under "Contacts from this folder" > Export | `.csv` in Downloads. Assumed to be the web form; check | [T] support.microsoft.com; form [M] |
| Classic Outlook for Windows | File > Open & Export > Import/Export > Export to a file > Comma Separated Values > the Contacts folder > file name > Finish | `.csv`, name chosen by the user, one folder at a time | [T] support.microsoft.com |
| The same, Swedish program | Arkiv > Öppna och exportera > Importera/exportera > Exportera till en fil > Kommaavgränsade värden > Kontakter > Slutför. On the web: Personer > Hantera kontakter > Exportera kontakter | as above | [T] support.microsoft.com sv-se |
| Outlook for Mac, legacy | File > Export gives an `.olm` archive. An older "Contacts to a list (tab-delimited text)" choice existed in Outlook 2011; a user of 16.80 could not find it | `.olm` or tab-separated `.txt` | [T] learn.microsoft.com Q&A, Apple forum |
| New Outlook for Mac | No CSV export found | not found. Tell Mac users to use Outlook on the web | [T] |

### 2.2 The classic form (Windows): 92 columns

Two independent open-source importers list these headers: Zimbra (all of them) and Roundcube (the 47 it uses). They agree on every English name Roundcube has. The Swedish column is Zimbra's `outlook-2003-csv`, locale `sv`. [T] The column order is Zimbra's and matches memory. [T, M]

Read columns by header, never by position: the wizard's "Map Custom Fields" button lets the user drop or move columns. [T]

| # | English | Swedish (Outlook 2003 list) |
|---|---|---|
| 1 | Title | Titel |
| 2 | First Name | Förnamn |
| 3 | Middle Name | Mellannamn |
| 4 | Last Name | Efternamn |
| 5 | Suffix | Namnsuffix |
| 6 | Company | Företag |
| 7 | Department | Avdelning |
| 8 | Job Title | Befattning |
| 9-11 | Business Street, Business Street 2, Business Street 3 | `Gatuadress, arbete` / `Gatuadress 2, arbete` / `Gatuadress 3, arbete` |
| 12 | Business City | `Ort, arbete` |
| 13 | Business State | `Region, arbete` |
| 14 | Business Postal Code | `Postadress, arbete` |
| 15 | Business Country/Region (older: Business Country) | `Land, arbete` |
| 16-18 | Home Street, Home Street 2, Home Street 3 | `Gatuadress, hem` / `Gatuadress 2, hem` / `Gatuadress 3, hem` |
| 19 | Home City | Hemort |
| 20 | Home State | `Region, hem` |
| 21 | Home Postal Code | `Postnr, hem` |
| 22 | Home Country/Region (older: Home Country) | `Land, hem` |
| 23-25 | Other Street, Other Street 2, Other Street 3 | Annan gata / Annan gata 2 / Annan gata 3 |
| 26 | Other City | Annan ort |
| 27 | Other State | Annan region |
| 28 | Other Postal Code | Annat postnummer |
| 29 | Other Country/Region (older: Other Country) | Annat land |
| 30 | Assistant's Phone | `Telefon, assistent` |
| 31 | Business Fax | Fax arbete |
| 32 | Business Phone | Arbete |
| 33 | Business Phone 2 | `Telefon 2, arbete` |
| 34 | Callback | Motringning |
| 35 | Car Phone | Biltelefon |
| 36 | Company Main Phone | `Företag, växel` |
| 37 | Home Fax | `Fax, hem` |
| 38 | Home Phone | Hem |
| 39 | Home Phone 2 | `Telefon 2, hem` |
| 40 | ISDN | ISDN |
| 41 | Mobile Phone | Mobiltelefon |
| 42 | Other Fax | `Fax, annan` |
| 43 | Other Phone | `Telefon, annan` |
| 44 | Pager | Personsökare |
| 45 | Primary Phone | Telefon 1 |
| 46 | Radio Phone | Telefon 2 |
| 47 | TTY/TDD Phone | TTY/TDD-telefon |
| 48 | Telex | Telex |
| 49 | Account | Konto |
| 50 | Anniversary | Årsdag |
| 51 | Assistant's Name | `Namn, assistent` |
| 52 | Billing Information | Fakturering |
| 53 | Birthday | Födelsedag |
| 54 | Business Address PO Box | `Arbetsadress, box` |
| 55 | Categories | Kategorier |
| 56 | Children | Barn |
| 57 | Directory Server | Katalogserver |
| 58 | E-mail Address | E-postadress |
| 59 | E-mail Type | E-posttyp |
| 60 | E-mail Display Name | E-postnamn |
| 61 | E-mail 2 Address | E-postadress 2 |
| 62 | E-mail 2 Type | E-posttyp 2 |
| 63 | E-mail 2 Display Name | E-postnamn 2 |
| 64 | E-mail 3 Address | E-postadress 3 |
| 65 | E-mail 3 Type | E-posttyp 3 |
| 66 | E-mail 3 Display Name | E-postnamn 3 |
| 67 | Gender | Kön |
| 68 | Government ID Number | Personnummer |
| 69 | Hobby | Hobby |
| 70 | Home Address PO Box | `Hemadress, box` |
| 71 | Initials | Initialer |
| 72 | Internet Free Busy | Ledig/upptagen-information för Internet |
| 73 | Keywords | Nyckelord |
| 74 | Language | Språk |
| 75 | Location | Plats |
| 76 | Manager's Name | `Namn, chef` |
| 77 | Mileage | Reseersättning (km) |
| 78 | Notes | Anteckningar |
| 79 | Office Location | Arbetsplats |
| 80 | Organizational ID Number | Organisationsnummer |
| 81 | Other Address PO Box | `Annan adress, box` |
| 82 | Priority | Prioritet |
| 83 | Private | Privat |
| 84 | Profession | Yrke |
| 85 | Referred By | Referens |
| 86 | Sensitivity | Känslighet |
| 87 | Spouse | Make maka |
| 88-91 | User 1, User 2, User 3, User 4 | Användare 1 / 2 / 3 / 4 |
| 92 | Web Page | Webbsida |

Notes on the Swedish names:

- They are from an old version. A public issue in another project lists headers it says come from a Swedish export: Förnamn, Efternamn, E-postadress, Företag, Befattning, Mobiltelefon and **`Telefon (arbete)`** where this list has `Arbete`. [T] So keep synonyms per column and check against a file from a current Swedish Outlook.
- Accept also `Suffix` for column 5. [M]
- Many Swedish headers contain a comma, so a proper CSV reader with quotes is a must.
- "Personnummer" may hold real identity numbers. Leave column 68 out unless the person asks for it. "Organisationsnummer" in column 80 may be a company's number.

Headers follow the program's language. Microsoft's Swedish help page says the headings must be in Outlook's default language. [T] The Zimbra file has the same list for da, de, es, fr, it, ja, nl, pl, pt_BR, ru, sv and tr; Roundcube has at least de, es, fi, fr and it, and no sv, da, nl or nb_NO file. [T] Zimbra also has an `outlook-unknown-csv` form without spaces in the names (`FirstName`, `BusinessCity`, `EmailAddress`, `Language1`). Its origin was not found. [T]

### 2.3 The web form (Outlook on the web, Outlook.com): 61 columns

The full list was read in a third-party converter's README (csv2vcard). A search summary of a PowerAddress page confirms the last nine, a Microsoft Q&A thread confirms the first part, and it matches memory. [T, M]

| # | Headers in order |
|---|---|
| 1-8 | First Name, Middle Name, Last Name, Title, Suffix, Nickname, Given Yomi, Surname Yomi |
| 9-11 | E-mail Address, E-mail 2 Address, E-mail 3 Address |
| 12-28 | Home Phone, Home Phone 2, Business Phone, Business Phone 2, Mobile Phone, Car Phone, Other Phone, Primary Phone, Pager, Business Fax, Home Fax, Other Fax, Company Main Phone, Callback, Radio Phone, Telex, TTY/TDD Phone |
| 29-37 | IMAddress, Job Title, Department, Company, Office Location, Manager's Name, Assistant's Name, Assistant's Phone, Company Yomi |
| 38-42 | Business Street, Business City, Business State, Business Postal Code, Business Country/Region |
| 43-47 | Home Street, Home City, Home State, Home Postal Code, Home Country/Region |
| 48-52 | Other Street, Other City, Other State, Other Postal Code, Other Country/Region |
| 53-61 | Personal Web Page, Spouse, Schools, Hobby, Location, Web Page, Birthday, Anniversary, Notes |

- To tell the forms apart: `Given Yomi`, `Nickname`, `IMAddress` or `Schools` means web; `E-mail Type`, `User 1` or `Categories` means classic.
- Difference that matters: **no Categories, no Private or Sensitivity, one street column per address**.
- Language: believed to be always English [M]. But Microsoft's Swedish page on importing to Outlook.com shows Swedish headings (Förnamn, Mellannamn, Efternamn, Titel, Suffix). [T] Accept both.

### 2.4 Encoding, separator, dates, multiple values

| Point | Classic | Web and new | Mark |
|---|---|---|---|
| Encoding | The computer's ANSI code page (Windows-1252 in Sweden). Letters outside it become `?`. One page reports question marks and a fix by changing the "language for non-Unicode programs" | UTF-8, probably with byte order mark | [M]; question marks [T] gnobal.net |
| What Microsoft's page says | "Use UTF-8" for import. It does not state the export's encoding | same | [T] |
| Separator | Comma. Under Swedish regional settings the list separator is `;`, and a file saved again from Excel has semicolons. Whether Outlook itself then writes `;` is not settled: Microsoft says Outlook does not support the semicolon as a separator, while Zimbra sets `;` for the French Outlook form | Comma | [T] support.microsoft.com, Zimbra |
| Quotes | Double quotes; notes and streets can hold line breaks inside quotes | same | [M] |
| Dates (Birthday, Anniversary) | Short date of the Windows regional settings: `1980-05-17` in Swedish, `5/17/1980` in US English | Form not found | [M] |
| Empty date | `0/0/00`. Roundcube has a rule for exactly this value | Believed empty | [T] Roundcube code |
| Empty date by macro or other tools | `1/1/4501`, or `01` parts | - | [T] slipstick.com |
| Several categories | One text, joined by the Windows list separator: `;` on a Swedish computer, `,` on a US one | no column | Property [S] VBA docs; in the CSV [M] |
| Private | True/False, in the program's language | no column | [M] |
| Priority, Sensitivity | Words such as Normal, in the program's language | no column | [M] |
| Phone numbers | Free text, as typed | same | [M] |

Rules for the reader:

1. Try UTF-8 first (with or without the mark); if the bytes are not valid, use Windows-1252, and show å, ä, ö in the preview.
2. Work out the separator from the header row.
3. A date with no digit other than 0 is empty. So is any year from 4500 up.
4. Split categories on both `;` and `,`, but show the result. A category name may hold a comma.
5. Never guess between day and month. Ask if no row settles it.
6. In classic files `E-mail Type` is `SMTP` for a normal address and `EX` for a colleague inside Exchange. With `EX` the address is an internal path that starts with `/o=`, not an e-mail address: skip it with a reason. [M]

### 2.5 vCard

| Point | Fact | Mark |
|---|---|---|
| Classic, one person | Open the contact > File > Save As > vCard Files (`.vcf`). One contact a file | [T]; file type "VCard format (.vcf)" [S] VBA docs |
| Classic, several | Select > Forward Contact > As a Business Card. One mail with one `.vcf` per contact. `ForwardAsVcard` does the same by macro | [T]; method [S] |
| Web, new Outlook | No vCard export found | [T] |
| Version | 2.1, quoted-printable for letters outside ASCII. Microsoft's own specification MS-OXVCARD says 3.0 on export. **The sources disagree: accept both** | [T] |
| Character set | A `CHARSET` parameter may be Windows-1252 or utf-8. Use the parameter, else the CSV rule | [M]; utf-8 seen in a forum thread [T] |
| Outlook's own lines | `X-MS-OL-DEFAULT-POSTAL-ADDRESS`, `X-MS-OL-DESIGN` | [T] |
| Photo | Inside the file as BASE64 | [M] |

People join the files with `copy *.vcf`, so a file may hold many cards. [T]

### 2.6 pst and olm

- Classic Outlook can also export to an Outlook data file, `.pst`. [T] It holds everything: categories, photos, groups, mail. [M] It is a binary form of Microsoft's own and may carry the whole mailbox. Refuse it with a message that asks for CSV or a sign-in.
- Mac's `.olm` is a zip archive with XML inside. [M] Same answer.

### 2.7 What an export leaves out

| Left out | Classic CSV | Web CSV | API | Mark |
|---|---|---|---|---|
| Photo | yes | yes | available | [T]; API [S] |
| Contact groups | yes | yes | available | [T]; API [S] |
| Categories | present | yes | present, colours need another scope | [T]; API [S] |
| The folder a contact was in | yes, one file per folder | yes | present | [M]; API [S] |
| The user's own custom fields | yes, unless mapped to a column | yes | only by name, as extended properties | [T]; API [S] |
| Created and changed dates, stable id | yes | yes | present | [M]; API [S] |
| Formatting in notes | yes | yes | yes, `personalNotes` is a string | [T]; API [S] |

Sources disagree on whether notes come along. Both header lists have a Notes column. [T]

## 3. API for reading

### 3.1 Sign-in (OAuth 2, authorization code)

| Point | Fact | Mark |
|---|---|---|
| Authorize URL | `https://login.microsoftonline.com/{tenant}/oauth2/v2.0/authorize` | [S] |
| Token URL | `https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token` | [S] |
| `{tenant}` | `common`: work and personal. `organizations`: work only. `consumers`: personal only. Or a tenant id. Use `common` | [S] |
| Authorize parameters | `client_id`, `response_type=code`, `redirect_uri`, `response_mode` (`query` or `form_post`), `scope`, `state`; optional `prompt` (`login`, `none`, `consent`, `select_account`), `login_hint`, `domain_hint`. Use `select_account`: many people have both a personal and a work account | [S]; advice mine |
| PKCE | `code_challenge`, `code_challenge_method=S256`, then `code_verifier`. Recommended for all apps, required for single-page apps | [S] |
| Code lifetime | About 10 minutes | [S] |
| Client secret | Required for a web app. A certificate or federated credential also works | [S] |
| Redirect URI type | "Web", not "spa": a refresh token for a `spa` address lives only 24 hours | [S] |
| Redirect URI rules | HTTPS (HTTP only for localhost), at most 256 characters. No query parameters and no wildcards if personal accounts may sign in, and at most 100 addresses | [S] |
| Access token lifetime | Random, 60 to 90 minutes. Use `expires_in` | [S] |
| Refresh token | Only with `offline_access`. A new one comes with every use: store it and delete the old one. The old one is not revoked by use | [S] |
| Refresh token lifetime | Newer page (December 2026): 90 days for a server app, 24 hours if the user signs in with an e-mail one-time code. The code-flow page says "no specified lifetime". Personal accounts are not in the table: not found | [S], pages disagree |
| When it dies early | User or admin revokes it, or an admin resets the password in the Microsoft 365 admin center. For a server app a password change by the user does not end it. Error `invalid_grant`: ask for a new sign-in | [S]; error on refresh [M] |

### 3.2 Scopes

| Scope (delegated) | Gives | Reference says admin consent | User may consent under Microsoft's managed policy | Personal accounts | Use |
|---|---|---|---|---|---|
| `Contacts.Read` | Contacts, folders, photos, delta, contact groups | No | **Yes** (not on the exception list) | Yes | **Ask** |
| `User.Read` | Name and address of the signed-in user | No | Yes | Yes | **Ask** |
| `offline_access` | Refresh token | No | Yes | Yes [M] | **Ask** |
| `MailboxSettings.Read` | Category list with colours; language, date form, time zone | No | **No** | Yes | Leave out, or ask later as an extra |
| `Contacts.Read.Shared` | Colleagues' shared folders | No | **No** | No | Leave out |
| `People.Read` | Ranked people list | No | **No** | Yes | Leave out |
| `OrgContact.Read.All` | The directory's outside contacts | **Yes** | No | No | Leave out |

All rows [S] except where marked. The exception list is on Entra's page "Manage app consent policies" (dated 22 January 2026). The setting is called "Let Microsoft manage your consent settings". Microsoft can change the list without notice, so handle a refusal as normal. `Contacts.ReadWrite` is on the list too; `Contacts.Read` was not on 21 December 2026.

There are no "sensitive" or "restricted" classes as at Google. The only split in the reference is admin consent, yes or no. [S]

### 3.3 Verification and assessment

| Point | Fact | Mark |
|---|---|---|
| Publisher verification | A blue "verified" badge on the consent screen; otherwise it says "Unverified" | [S] |
| What happens without it | Risk-based step-up consent is on by default. Users in other tenants cannot consent to a multi-tenant app registered after 8 November 2020, not verified, that asks for more than basic sign-in. They get **AADSTS90094**, "only an admin can grant", or a request form to their admin | [S] |
| Stricter tenants | An admin may allow only verified publishers and "low impact" permissions, or forbid user consent altogether | [S] |
| Personal accounts | Whether an unverified app is stopped there: not found. Belief: it works, with an "unverified" notice | [M] |
| Cost and yearly renewal | No charge and no licence. No renewal is mentioned | [S] |
| Security assessment | No mandatory assessment was found for these scopes. Publisher Attestation and Microsoft 365 App Certification are separate programs and complementary to verification | [S]; "voluntary" is a reading, not a quote |
| Attestation | Free, valid one year | [T] learn.microsoft.com |

### 3.4 Hosts for the gate

| Host | For | Mark |
|---|---|---|
| `login.microsoftonline.com` | Authorize (browser) and token (server) | [S] |
| `graph.microsoft.com` | All data, also photos (binary from the same address) | [S] |
| `login.live.com` | Only the user's browser may pass through it with a personal account. The server never calls it | [M] |

No per-tenant hosts and no download redirects are described for contacts. [S] `@odata.nextLink` and `@odata.deltaLink` are full addresses on `graph.microsoft.com`: still check the host before each call. US government clouds use other hosts (`graph.microsoft.us`, `dod-graph.microsoft.us`) and personal accounts do not exist there. [S] Leave them out.

### 3.5 Calls

Base: `https://graph.microsoft.com/v1.0`. All are `GET` with `Authorization: Bearer`.

| Call | Gives | Mark |
|---|---|---|
| `/me` | `id`, `displayName`, `mail`, `userPrincipalName` (the test of the connection) | [S] exists; field choice [M] |
| `/me/contacts` | Contacts in the **default** folder only | [S] |
| `/me/contactFolders` | Folders: `id`, `displayName`, `parentFolderId` | [S] |
| `/me/contactFolders/{id}/childFolders` | Subfolders, one level at a time | [S] |
| `/me/contactFolders/{id}/contacts` | Contacts in one folder | [S] |
| `/me/contacts/{id}` | One contact | [S] |
| `/me/contacts/{id}/photo` | Photo metadata: `id`, `height`, `width` | [S] |
| `/me/contacts/{id}/photo/$value` | The picture as raw bytes. 404 if there is none | [S] |
| `/me/contactFolders/{id}/contacts/delta` | First read and changes, per folder | [S] |
| `/me/contacts/delta` | The same for the default folder. In the v1.0 metadata file, not on the docs page | [S] metadata |
| `/me/contactFolders/delta` | Changes to the folders | [S] |
| `/me/distributionLists` | Contact groups | [S] |
| `/me/distributionLists/{id}?$expand=members` | One group with members | [S] |
| `/me/outlook/masterCategories` | Categories with colour. Needs `MailboxSettings.Read` | [S] |

**Default folder.** The docs' example shows `/me/contactFolders` returning a folder called "Contacts". Users report that it does not list the default folder. [S and T disagree] So always read `/me/contacts` first, note the `parentFolderId` of its contacts, and skip that id if it shows up in the folder list.

**A colleague's folder** is read at `/users/{id}/contactFolders/{folder-id}/contacts` with `Contacts.Read.Shared`. [S]

### 3.6 Paging and query options

| Point | Fact | Mark |
|---|---|---|
| Next page | `@odata.nextLink`: use the whole address as it is, until it is gone. A page may be empty and still have a next link | [S] |
| `$top` | Minimum 1. The maximum depends on the API. **For contacts neither maximum nor default is documented**: not found | [S] |
| Believed values | Default 10, maximum 1000 | [M] |
| What to do | Ask for `$top=100` and accept fewer | advice |
| `$select` | Supported. Name every property wanted | [S] |
| `$orderby`, `$filter`, `$skip`, `$count`, `$search`, `$expand` | Listed for `/me/contacts` in the metadata; which properties work is not documented | [S] metadata |
| `$filter` on address | Only `emailAddresses/any(a:a/address eq '...')`. No other operator, no other sub-property | [S] |
| Stable order | `$orderby=createdDateTime` should help while contacts change. Try it live | [M] |
| Batch | `POST /$batch`, up to 20 calls. Each call inside counts for the limits. It is a POST, so leave it out of a read-only gate | [S]; advice mine |

### 3.7 Fields of a contact (v1.0)

All [S], from the resource page and the metadata file. Every value may be null or an empty string.

| Property | Type |
|---|---|
| `id` | String. Changes if the contact moves to another folder, unless immutable ids are on |
| `changeKey` | String, changes at every edit |
| `createdDateTime`, `lastModifiedDateTime` | DateTimeOffset, ISO 8601, UTC |
| `parentFolderId` | String |
| `categories` | String collection: names, not ids |
| `displayName`, `fileAs` | String |
| `givenName`, `middleName`, `surname`, `nickName`, `initials` | String |
| `title` | String: courtesy title, not the job |
| `generation` | String: the suffix |
| `yomiGivenName`, `yomiSurname`, `yomiCompanyName` | String: Japanese reading of the name |
| `emailAddresses` | Collection of { `name`, `address` }, both String. The page's example also shows a `type` (for example `personal`) that the v1.0 type does not list |
| `primaryEmailAddress`, `secondaryEmailAddress`, `tertiaryEmailAddress` | One { `name`, `address` } each |
| `imAddresses` | String collection |
| `mobilePhone` | String: one number |
| `businessPhones`, `homePhones` | String collections |
| `businessAddress`, `homeAddress`, `otherAddress` | { `street`, `city`, `state`, `postalCode`, `countryOrRegion` }, all String. An empty address is `{}`. Country is free text |
| `companyName`, `department`, `jobTitle`, `officeLocation`, `profession` | String |
| `businessHomePage` | String |
| `manager`, `assistantName`, `spouseName` | String |
| `children` | String collection |
| `birthday` | DateTimeOffset in UTC |
| `personalNotes` | String |

- Relations: `photo`, `extensions`, `singleValueExtendedProperties`, `multiValueExtendedProperties`. [S]
- **Not in v1.0:** fax, pager, car, main and "other" phones, wedding anniversary, gender, websites, follow-up flag, private mark. Beta has `phones`, `websites`, `gender`, `weddingAnniversary`, `flag` and `postalAddresses`. [S] Do not build on beta. So for phones a classic CSV can hold more than the API gives.
- **Birthday:** it is a date sent as a point in time. The hour is often not midnight (11:59 UTC is seen). Take the UTC calendar date and never convert to local time. [T] A birthday without a year: not found, try it live.
- **Not more than three e-mail addresses** in Outlook. [M]
- Limits on business and home phones: two each. [M]

### 3.8 Contact groups

| Type | Fields | Mark |
|---|---|---|
| `distributionList` | `id`, `displayName`, `notes`, `categories`, `personId`, `createdDateTime`, `lastModifiedDateTime`, `changeKey` | [S] |
| `distributionListMember` | `id`, `displayName`, `memberId`, `type` (`contact`, `oneOff`, `mailbox`, `privateDL`, `unknownFutureValue`), relation `contact` | [S] |

- `members` comes only with `$expand=members`. The page documents this on the single-group call, so make one call per group. [S]
- The member type has no address field of its own. For `oneOff` members look at `id` and `displayName` in a live test. [S], conclusion mine
- Global cloud only. No delta was found for groups: read them all again each time. [S]
- The feature is new. On an error, go on without groups and say so in the report.

### 3.9 Changes since last time

| Point | Fact | Mark |
|---|---|---|
| How | Call delta per folder. Follow `@odata.nextLink` to the end, then keep `@odata.deltaLink`. Next time call that link. A page never has both | [S] |
| The first round | Returns everything in the folder, so it can be the import itself | [S] |
| Query options | Only `$select` is described. Give it in the first call; the links remember it. `id` always comes | [S] |
| Page size | Header `Prefer: odata.maxpagesize={x}`. Maximum not documented; a Q&A answer says 200 | [S]; 200 [T] |
| Removed | An item with `id` and `@removed` with `reason` `deleted` or `changed` | [S] |
| Moved to another folder | Gone from one folder's delta, new in the other's. With immutable ids both have the same id: handle all folders before treating a contact as deleted | [M]; stable id [S] |
| Order and repeats | No order is promised, and the same change can come twice | [S] |
| How long a link lives | Not fixed for Outlook: old tokens fall out of a cache | [S] |
| Link too old | A 4xx error with a code such as `syncStateNotFound`. Start over | [S] |
| Reset | `410 Gone` with a `Location` header holding an address with an empty `$deltatoken`. Start over | [S] |
| After starting over | Compare with what was imported by id. No `@removed` comes for contacts deleted in between | [M] |

`$filter=lastModifiedDateTime ge ...` on `/me/contacts` is believed to work. [M] It is not documented for contacts and would not show deletions. Use delta; keep the filter only as a way out after a live test.

**Immutable ids.** Send `Prefer: IdType="ImmutableId"` on **every** request, also on next and delta links. [S] The id then survives moves between folders. It changes if the contact goes to an archive mailbox, or is exported and imported again. Ids are case-sensitive. Folder ids are constant anyway. Two preferences go in one header, separated by a comma. [M]

### 3.10 Limits and errors

| Limit | Value | Mark |
|---|---|---|
| Per app and mailbox | 10,000 requests in 10 minutes | [S] |
| Per app and mailbox, at the same time | **4 requests** | [S] |
| Upload | 150 MB in 5 minutes; does not matter here | [S] |
| Per app, all tenants | 130,000 requests in 10 seconds | [S] |

One mailbox at its limit does not affect another. [S] Photos cost one call per contact, so run at most 2 or 3 at a time and fetch them last.

| Answer | Meaning and action | Mark |
|---|---|---|
| `429` | Header `Retry-After` in seconds. Body `error.code` `TooManyRequests`, with `innerError` and `message`. Wait that long, then retry. No header: wait longer each time. Calls made while blocked also count | [S] |
| `503` | Temporary. May have `Retry-After` | [S] |
| `504` | Temporary. Retry with growing waits | [S]; action [M] |
| `509` | Too much bandwidth. Wait | [S] |
| `401` | Token missing or not valid. Refresh once, then ask for a new sign-in | [S]; action [M] |
| `403` | No permission, no licence, or a conditional access rule (`insufficient_claims`) | [S] |
| `404` on a photo | No photo. Normal | [S] |
| `404` with `MailboxNotEnabledForRESTAPI` | No cloud mailbox. Tell the person to use the file | [M] |
| `400` or `403` on `masterCategories` | Go on without colours | advice |

Error body: `{ "error": { "code", "message", "innerError": { "code", "request-id", "date" } } }`. [S] Keep `request-id` in the log.

## 4. Settings worth bringing over

| Setting | From | Worth it | Mark |
|---|---|---|---|
| Category names in use | The `categories` of the contacts read, or the CSV column | Yes. Needs no extra scope. Unused names are missed, which is no loss | [S] |
| Category colours | `/me/outlook/masterCategories`: `displayName`, `color` (`none`, `preset0` to `preset24`) | Only if `MailboxSettings.Read` was granted | [S] |
| Folder names | `/me/contactFolders` | Yes: people sort customers by folder. Offer each folder as a tag, or as "do not import" | [S] |
| Contact groups | `/me/distributionLists` | Yes, as tags | [S] |
| Language, time zone, date form | `/me/mailboxSettings`: `language`, `timeZone`, `dateFormat`, `timeFormat` | No, not worth the scope | [S] |

Colours in the desktop program: `preset0` red, 1 orange, 2 brown, 3 yellow, 4 green, 5 teal, 6 olive, 7 blue, 8 purple, 9 cranberry, 10 steel, 11 dark steel, 12 gray, 13 dark gray, 14 black, 15 to 24 the dark forms of 0 to 9. [S] The real colour depends on the Outlook program. Map them to the platform's own colour tokens.

## 5. Mapping to the CRM template

| Graph property | Classic CSV | Web CSV | CRM record and field | Note |
|---|---|---|---|---|
| `givenName` + `middleName` | First Name + Middle Name | same | contact `first_name` | |
| `surname` | Last Name | same | contact `last_name` | Required. See the rule below |
| `primaryEmailAddress`, else first in `emailAddresses` | E-mail Address | same | contact `email` | One only. Skip `EX` addresses |
| `mobilePhone`, else `businessPhones[0]`, else `homePhones[0]` | Mobile Phone, Business Phone, Primary Phone, Home Phone | same | contact `phone` | One only |
| `jobTitle` | Job Title | same | contact `job_title` | Not `title` |
| `companyName` | Company | same | company `name`; contact `company` | Plain text in Outlook. One company per distinct trimmed name; show near doubles in the preview |
| `businessHomePage` | Web Page | same | company `website` | Only if there is a company |
| `businessAddress` | Business Street to Country/Region | same | company `address` | First non-empty one. Report if contacts of one company differ |
| not in v1.0 | Company Main Phone | same | company `phone` | |
| `categories` | Categories | none | contact `tags` | New options are added to the multiChoice after confirmation |
| Folder name, group name | none | none | contact `tags` | Offer, off by default |
| `personalNotes` | Notes | same | note `body`, with `contact` | Only if not empty |
| signed-in user | none | none | contact `owner`, company `owner` | The person who runs the import, if they agree |
| `id` (immutable) | none | none | The import's own link table | |
| `createdDateTime`, `lastModifiedDateTime` | none | none | Import data only | Not `last_contacted`: a change is not a contact |

**Name rule.** In `templates/crm/objects/contact.json` only `last_name` is marked `required`; `first_name` is not. With no surname, use the last word of `displayName` or `fileAs`. With no name at all but a company: offer to import it as a company only. With only an address: use the part before the `@` and flag the row.

**No home in the template.** A contact has no field for these. Put them in a new custom field if the person wants, or in one "More details" note, or leave them out with a line in the report:

- second and third e-mail address; all phones after the first; fax; IM addresses
- home, business and other address of the contact
- birthday, anniversary, photo
- courtesy title, suffix, nickname, initials, yomi names
- department, office, profession, manager, assistant
- spouse, children, hobby, gender, government id: **private matters, leave out by default**
- `User 1` to `User 4`, Account, Billing Information, Referred By, Mileage, Keywords: free text that some companies use for customer numbers. Show them if any row has a value

**Privacy.** The address book also holds friends, family and doctors. Classic files mark some rows `Private`; Graph v1.0 has no such property on a contact. [S] So let the person choose folders and rows before anything is loaded, and leave out rows marked private by default.

Nothing in Outlook contacts fits company `industry` or `size`, lead, deal, interaction, task or quote.

## 6. What the platform's owner must do before a live test

| Step | Detail | Mark |
|---|---|---|
| 1. A tenant | A Microsoft Entra tenant and an Azure account with an active subscription (free to create). Use a work account, not a personal one: an app registered with a personal account can never be verified | [S] |
| 2. App registration | entra.microsoft.com > Entra ID > App registrations > New registration. Account type "Any Entra ID Tenant + Personal Microsoft accounts" (manifest `AzureADandPersonalMicrosoftAccount`) | [S] |
| 3. Redirect address | Platform "Web", HTTPS, no query parameters | [S] |
| 4. Secret or certificate | Store it in the platform's secret store and note the end date. Secrets last at most 24 months | [S]; 24 months [M] |
| 5. Permissions | Delegated, Microsoft Graph: `Contacts.Read`, `User.Read`, `offline_access` | [S] |
| 6. Publisher domain | A DNS-verified domain. `*.onmicrosoft.com` does not count for verification | [S] |
| 7. Publisher verification | Needs a verified Microsoft AI Cloud Partner Program account (the global one), tied to the same tenant, an e-mail domain that matches, multifactor sign-in, and the right roles in both places. Minutes if all this is in place. Verifying the partner account itself takes longer | [S]; last sentence [M] |
| 8. Test accounts | (a) a free Outlook.com account; (b) a mailbox in a Microsoft 365 tenant, to see the work-account consent; (c) a second tenant, to see what a customer sees | [M] |

- **Order:** steps 1 to 5 are enough for a test in the owner's own tenant and with a personal account. Step 7 is needed before the first customer with a work account.
- **Cost:** contacts are not on the list of metered Graph APIs; standard APIs are part of the user's licence. [S] Verification is free. [S]
- **Test tenant:** the Microsoft 365 Developer Program is free and Microsoft's test guide still recommends it. [S] But its sandbox now goes only to accounts that qualify, such as Visual Studio Professional or Enterprise subscribers and certain partners; many people are refused. [T] Otherwise pay for one small Microsoft 365 licence with Exchange.
- **Customer blocked?** The customer's admin can approve once for all at `https://login.microsoftonline.com/{tenant}/adminconsent?client_id=...`. [M] Prepare a short text for that admin.
- **Test data to make by hand:** a contact with three addresses and all phones; one with only a company; one with a birthday and one with a birthday without a year; a subfolder in a subfolder; two categories, one with a comma in the name; a group with a contact and a free address; a photo; a contact marked private.
- **Files to collect once:** a classic export from a Swedish Windows, a web export with the language set to Swedish, and one `.vcf`. They settle the open points of section 2.

## 7. Official SDK, OpenAPI or discovery description

For reading shapes only.

| What | Where | Licence | Mark |
|---|---|---|---|
| OpenAPI file, v1.0 (45 MB) | `github.com/microsoftgraph/msgraph-metadata`, `openapi/v1.0/openapi.yaml` | MIT | [S] |
| TypeScript types | npm `@microsoft/microsoft-graph-types` 2.43.1 | MIT | [S] |
| JavaScript client | npm `@microsoft/microsoft-graph-client` 3.1.0 | MIT | [S] |
| Newer TypeScript SDK | npm `@microsoft/msgraph-sdk` 1.0.0-preview.97, still a preview | MIT | [S] |
| Python SDK | PyPI `msgraph-sdk` 1.68.0 | MIT | [S] |
| Docs source | `github.com/microsoftgraph/microsoft-graph-docs-contrib` | CC BY 4.0 for the text | [S] |

A plain HTTP client is enough: about ten GET calls. The header lists in section 2 were read in GPL-licensed (Roundcube) and other third-party code. [M] Only the column names, which are Outlook's own, were taken. Copy no code or files from there.

## 8. Sources

All read on 21 December 2026.

### Read at source

Under `https://raw.githubusercontent.com/microsoftgraph/microsoft-graph-docs-contrib/main/`:

- `api-reference/v1.0/api/`: `user-list-contacts.md`, `user-list-contactfolders.md`, `contactfolder-list-contacts.md`, `contactfolder-list-childfolders.md`, `contact-get.md`, `contact-delta.md`, `contactfolder-delta.md`, `profilephoto-get.md`, `user-list-people.md`, `orgcontact-list.md`, `outlookuser-list-mastercategories.md`, `user-get.md`, `user-get-mailboxsettings.md`, `user-list-distributionlists.md`, `distributionlist-get.md`
- `api-reference/v1.0/resources/`: `contact.md`, `contactfolder.md`, `outlookcategory.md`, `mailboxsettings.md`, `emailaddress.md`, `physicaladdress.md`, `phone.md`, `profilephoto.md`, `person.md`, `orgcontact.md`, `distributionlist.md`, `distributionlistmember.md`
- `api-reference/v1.0/includes/permissions/`: the tables of the calls above
- `api-reference/beta/resources/`: `contact.md`, `distributionlist.md`
- `concepts/`: `permissions-reference.md`, `throttling.md`, `throttling-limits.md`, `paging.md`, `query-parameters.md`, `delta-query-overview.md`, `delta-query-messages.md`, `outlook-immutable-id.md`, `outlook-contacts-concept-overview.md`, `outlook-get-shared-contacts-folders.md`, `auth-v2-user.md`, `errors.md`, `deployments.md`, `hybrid-rest-support.md`, `metered-api-overview.md`, `metered-api-list.md`, `json-batching.md`, `whats-new-overview.md`, `sdks/sdks-overview.md`
- `includes/`: `throttling-outlook.md`, `outlook-mailbox-type-support.md`, `permissions-notes/`

Under `https://raw.githubusercontent.com/MicrosoftDocs/entra-docs/main/docs/`:

- `identity-platform/`: `v2-oauth2-auth-code-flow.md`, `v2-protocols.md`, `refresh-tokens.md`, `access-tokens.md`, `configurable-token-lifetimes.md`, `reply-url.md`, `publisher-verification-overview.md`, `application-consent-experience.md`, `quickstart-register-app.md`, `quickstart-create-new-tenant.md`, `test-setup-environment.md`, `howto-modify-supported-accounts.md`, `v2-supported-account-types.md`
- `identity/enterprise-apps/`: `manage-app-consent-policies.md`, `configure-user-consent.md`, `configure-risk-based-step-up-consent.md`

Others:

- `https://raw.githubusercontent.com/microsoftgraph/msgraph-metadata/master/openapi/v1.0/openapi.yaml` and `LICENSE`
- `https://raw.githubusercontent.com/MicrosoftDocs/VBA-Docs/main/api/`: `Outlook.OlSaveAsType.md`, `Outlook.ContactItem.SaveAs.md`, `Outlook.ContactItem.ForwardAsVcard.md`, `Outlook.ContactItem.Categories.md`
- `registry.npmjs.org` and `pypi.org`: package data of the packages in section 7

### Second-hand, opened

- Zimbra: `https://raw.githubusercontent.com/Zimbra/zm-mailbox/develop/store-conf/conf/contacts/zimbra-contact-fields.xml` (classic headers: 14 lists, English twice)
- Roundcube: `https://raw.githubusercontent.com/roundcube/roundcubemail/master/program/lib/Roundcube/rcube_csv2vcard.php` and `program/localization/{en_US,de_DE}/csv2vcard.inc`
- csv2vcard: `https://raw.githubusercontent.com/michalbe/csv2vcard/master/README.md` (web headers)
- `https://github.com/Adamact/Algamo-CRM/issues/52` (Swedish headers, seven names, through a page reader)

### Second-hand, seen only as a search summary

The page itself was not opened.

- `support.microsoft.com`: "Import or export contacts in Outlook using a .csv file" (en-us, sv-se), "Create or edit .csv files to import into Outlook" (en-us, sv-se), "Import contacts to Outlook.com" (sv-se), "Export contacts from Outlook.com or Outlook on the web", "Import contacts from an Excel spreadsheet to classic Outlook"
- `learn.microsoft.com`: Q&A threads on Mac export, on page size 200 for delta, on the default contacts folder (854621), on the web form's headers (4574680), on the Developer Program; "Publisher Attestation"
- `https://officeprotocoldoc.z19.web.core.windows.net/files/MS-OXVCARD/` (vCard version on export)
- `poweraddress.jp/ref/office365-outlook-field/`, `tweaks.com/migrate-contacts-365-to-apple`, `gnobal.net/2521/`, slipstick.com forum, `github.com/Robbes/Ownpace/pull/833`, `github.com/mpalermiti/outlook-mcp/issues/163`

### Could not be reached

- `support.microsoft.com`: refused by the network settings. The two help pages on CSV export and CSV headings, and their sample file, are the ones to open first when it is allowed.
- `tweaks.com`: refused by the network settings.
- `learn.microsoft.com`: not tried directly, because this machine's network refuses it. Its text was read from the docs repositories instead, except the Developer Program FAQ and the App Certification pages.
- `grep.app`: refused by the network settings.

### Not found

- A real current export file of either CSV form, and so proof of encoding, byte order mark, separator under Swedish settings and date form.
- Swedish headers from a version newer than Outlook 2003, apart from the seven names above.
- `$top` default and maximum for contacts; refresh token lifetime for personal accounts; birthdays without a year; whether an unverified app is stopped for personal accounts.
