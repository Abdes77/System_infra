# Google Contacts (People API)

Research of 21 December 2026, for the builders of "switching in" (`docs/design/part-40.md`).

How sure each fact is:

- **[S]** read at source: opened on Google's own server or repository on 21 December 2026.
- **[G]** seen only as a search result's summary of a named Google page. The page itself could not be opened (section 8). Treat it as second-hand.
- **[T]** second-hand: a third-party page, file or program, named where used. "[T, search]" means only a search summary of it was seen.
- **[M]** from memory, not checked.

## In short

- Read contacts with `GET https://people.googleapis.com/v1/people/me/connections` and the scope `contacts.readonly`. That one scope also covers the labels (`contactGroups.list`). [S]
- The scope is reported as *sensitive*, not *restricted*: Google reviews the app, but no yearly security assessment (CASA) is needed. [G for the People API as a group, T for each scope] The console shows the final class.
- The Google CSV has two header sets: older (`Given Name`, `Group Membership`, `E-mail 1 - Type`) and newer (`First Name`, `Labels`, `E-mail 1 - Label`). Support both. The newer one was in use by 6 July 2025 [T]; the exact change date was not found.
- Numbered columns grow with the data. Never fix their number. One cell can hold several values joined with ` ::: `. [T]
- A sync token lives 7 days after the full sync. When it has expired, look for the reason `EXPIRED_SYNC_TOKEN`, not for a status number, and read everything again. [S]
- An app in "Testing" status gets refresh tokens that die after 7 days. [G] So a test connection breaks each week until the app is published.

## 1. Who uses it and what a small company keeps in it

| Fact | Mark |
|---|---|
| Every Google account has Google Contacts: free Gmail accounts and paid Google Workspace accounts. Android phones usually sync to it. | [M] |
| A small company typically keeps customers, suppliers and private contacts mixed in one person's address book. Labels such as "Customers" are often the only sorting. | [M] |
| An address book belongs to one user, not to the company. Three employees means three connections, with overlap. Plan for duplicates. | [M] |
| "Contacts" and "Other contacts" are two sets. "Other contacts" are not in any contact group and are typically created automatically from interactions. | [S] discovery file |
| A Workspace company also has a directory: domain profiles (colleagues) and domain contacts (shared outside contacts). It is a third set with its own call and scope. | [S] discovery file |
| Account limit: 25,000 contacts. | [G] help page 15147365 |
| Per contact: 128 KB, 500 fields, 1,024 characters per field. | [T, search] forum posts on support.google.com; check |

There is no company record. A company is only a text in the contact's organization field. [S]

## 2. Export by hand

### 2.1 Where to click

| Step or fact | Mark |
|---|---|
| Open `contacts.google.com` on a computer. | [G] help page 7199294 |
| Tick one contact. To take all, use "Selection actions" at the top left, then "All". | [G] 7199294 |
| "More actions" (three dots) at the top right, then "Export". | [G] 7199294 |
| An "Export" entry can also be on the page itself. The dialog lets the user take the selected contacts, one label, or all contacts. | [M] |
| Choices: "Google CSV", "Outlook CSV", "vCard (for iOS Contacts)". | [M] for the exact words; "Google CSV", CSV and vCard are [G] 7199294 |
| Swedish button words: Google's Swedish help page says "Exportera". Other Swedish menu words were not confirmed. | [G] 7199294 with `hl=sv` |
| Android: Contacts app, settings, "Export", "Export to .vcf file". Gives vCard only. | [G] 7199294, Android version |

Advise the customer to choose **Google CSV**. It keeps the labels and every value.

### 2.2 The three files

| | Google CSV | Outlook CSV | vCard | Mark |
|---|---|---|---|---|
| File name | `contacts.csv` | `contacts.csv` | `contacts.vcf` | [M] |
| Separator | comma, `"` as quote | comma | not a table | [T] sample files for Google CSV; [M] for the rest |
| Encoding | UTF-8 | reported as a Windows code page, so å ä ö may break | UTF-8 | [T, search] getinboxzero.com for both CSV forms; [M] for vCard |
| Byte order mark | not confirmed. The sample files have none, but they were edited by hand. | not found | none | [T] samples; [M] vCard |
| Line ends | not confirmed (the samples were re-saved) | not found | CRLF | [M] |
| Line breaks inside a cell | yes, in `Notes` and `Address n - Formatted` | yes | escaped as `\n` | [M] |

Rule for the reader: accept UTF-8 with and without a byte order mark, UTF-16 with one (older Google exports used UTF-16 [M]), and Windows-1252. Do not assume. Both CSV files can have the same name, so tell them apart by the header row.

### 2.3 Google CSV, newer header set

Source: the sample files and field list in the Rust package `google-contacts-csv` 0.2.0 (samples dated 6 July 2025 and 6 December 2026) and the test file `google.csv` in Roundcube. All [T]. No Google page listing the *export* headers was found.

Fixed columns, in this order:

`First Name`, `Middle Name`, `Last Name`, `Phonetic First Name`, `Phonetic Middle Name`, `Phonetic Last Name`, `Name Prefix`, `Name Suffix`, `Nickname`, `File As`, `Organization Name`, `Organization Title`, `Organization Department`, `Birthday`, `Notes`, `Photo`, `Labels`

Then repeated groups, in this order (`n` starts at 1):

| Group | Columns |
|---|---|
| E-mail | `E-mail n - Label`, `E-mail n - Value` |
| Phone | `Phone n - Label`, `Phone n - Value` |
| Address | `Address n - Label`, `Address n - Formatted`, `Address n - Street`, `Address n - City`, `Address n - PO Box`, `Address n - Region`, `Address n - Postal Code`, `Address n - Country`, `Address n - Extended Address` |
| Relation | `Relation n - Label`, `Relation n - Value` |
| Website | `Website n - Label`, `Website n - Value` |
| Event | `Event n - Label`, `Event n - Value` |
| Custom field | `Custom Field n - Label`, `Custom Field n - Value` |

- The organization columns have **no** number here. The older set numbers them.
- There is no full-name column here. The older set has `Name`.
- Chat (IM) columns were not in any sample. Whether an exported contact with a chat address adds `IM n - …` is not found.

### 2.4 Google CSV, older header set

Source: test file `gmail.csv` in Roundcube [T], except rows marked otherwise.

Fixed columns, in this order:

`Name`, `Given Name`, `Additional Name`, `Family Name`, `Yomi Name`, `Given Name Yomi`, `Additional Name Yomi`, `Family Name Yomi`, `Name Prefix`, `Name Suffix`, `Initials`, `Nickname`, `Short Name`, `Maiden Name`, `Birthday`, `Gender`, `Location`, `Billing Information`, `Directory Server`, `Mileage`, `Occupation`, `Hobby`, `Sensitivity`, `Priority`, `Subject`, `Notes`, `Group Membership`

Later files of this set also had `Language` and `Photo` between `Notes` and `Group Membership`. [M]

| Group | Columns | Mark |
|---|---|---|
| E-mail | `E-mail n - Type`, `E-mail n - Value` | [T] |
| Chat | `IM n - Type`, `IM n - Service`, `IM n - Value` | [M] |
| Phone | `Phone n - Type`, `Phone n - Value` | [T] |
| Address | `Address n - Type`, then `Formatted`, `Street`, `City`, `PO Box`, `Region`, `Postal Code`, `Country`, `Extended Address`, each as `Address n - …` | [T] |
| Organization | `Organization n - Type`, then `Name`, `Yomi Name`, `Title`, `Department`, `Symbol`, `Location`, `Job Description`, each as `Organization n - …` | [T] |
| Relation | `Relation n - Type`, `Relation n - Value` | [T] |
| Website | `Website n - Type`, `Website n - Value` | [T] |
| Event | `Event n - Type`, `Event n - Value` | [M] |
| Custom field | `Custom Field n - Type`, `Custom Field n - Value` | [T, search] googleappsmanual.blogspot.com, 2011 |

**When did it change?** Not found. What is known: the newer set is in a sample whose file name is dated 6 July 2025 [T], and Roundcube 1.7.7 (2026) was fixed because it knew only the older names [T, search, pull request 10410]. From memory it changed during 2024 [M]. Old files stay on customers' disks, so read both.

How to tell the forms apart: `Given Name` + `Group Membership` = older; `First Name` + `Labels` = newer; `First Name` + `E-mail Address` = Outlook form.

**A third spelling exists: Google's import template.** The import help page shows `Email n - Label` and `Phone n - Value` (no hyphen in "Email"), and its British version writes "Organisation" and "Phone n – value". [G] 15147365. Another source says the downloaded template uses `E-mail 1 - …`. [T, search] A customer may hand over a filled-in template, so match headers without regard to case, hyphen in "e-mail", kind of dash, and s/z in "organi?ation".

### 2.5 Outlook CSV

The full list below is **[M]**. Several third-party pages carry the same list, but only search summaries were seen, and those confirmed only a few names. Check it against a real export before a fixed profile is shipped.

| Part | Columns |
|---|---|
| Name and self | `First Name`, `Middle Name`, `Last Name`, `Title`, `Suffix`, `Initials`, `Web Page`, `Gender`, `Birthday`, `Anniversary`, `Location`, `Language`, `Internet Free Busy`, `Notes` |
| E-mail | `E-mail Address`, `E-mail 2 Address`, `E-mail 3 Address` |
| Phones, first block | `Primary Phone`, `Home Phone`, `Home Phone 2`, `Mobile Phone`, `Pager`, `Home Fax` |
| Home address | `Home Address`, `Home Street`, `Home Street 2`, `Home Street 3`, `Home Address PO Box`, `Home City`, `Home State`, `Home Postal Code`, `Home Country` |
| People | `Spouse`, `Children`, `Manager's Name`, `Assistant's Name`, `Referred By` |
| Phones, work | `Company Main Phone`, `Business Phone`, `Business Phone 2`, `Business Fax`, `Assistant's Phone` |
| Work | `Company`, `Job Title`, `Department`, `Office Location`, `Organizational ID Number`, `Profession`, `Account` |
| Work address | `Business Address`, `Business Street`, `Business Street 2`, `Business Street 3`, `Business Address PO Box`, `Business City`, `Business State`, `Business Postal Code`, `Business Country` |
| Other | `Other Phone`, `Other Fax`, `Other Address`, `Other Street`, `Other Street 2`, `Other Street 3`, `Other Address PO Box`, `Other City`, `Other State`, `Other Postal Code`, `Other Country` |
| Rest | `Callback`, `Car Phone`, `ISDN`, `Radio Phone`, `TTY/TDD Phone`, `Telex`, `User 1`, `User 2`, `User 3`, `User 4`, `Keywords`, `Mileage`, `Hobby`, `Billing Information`, `Directory Server`, `Sensitivity`, `Priority`, `Private`, `Categories` |

- `Title` here is the name prefix ("Dr"), not the job. The job is `Job Title`. [T] Roundcube's column map reads it so.
- Real Outlook uses `Business Country/Region` and `Home Country/Region` [T, Roundcube]; Google's form uses `Business Country` and `Home Country` [M]. Accept both.
- At most three e-mails fit. More are lost or moved. [M]
- Labels go to `Categories`, joined with `;`. [M]

### 2.6 Values inside the CSV files

| Value | Form | Mark |
|---|---|---|
| Labels cell | names joined with ` ::: ` (space, three colons, space), for example `Friend ::: * myContacts` | [T] package sample; `:::` also [G] 15147365 |
| `* myContacts` | the system group every normal contact is in. `* ` marks a system group (another is `* starred`). Drop `* myContacts`; do not make a tag of it. | [T] sample for myContacts; [M] for starred |
| E-mail label `* ` | a star at the start marks the main address. After it comes the label, or nothing: `* `, `* Work`. Strip it, and prefer that column as the contact's e-mail. | [T] sample shows `* `; meaning is [M] |
| Several values in one cell | values with the **same** label are joined with ` ::: ` in one `Value` cell. So `Phone 1 - Value` can hold two numbers. Split it. | [M] |
| A user's own label containing `:::` | cannot be told from the separator | [M] |
| Birthday | `YYYY-MM-DD`; without a year `--MM-DD` (perhaps with a space before it). The import page gives `YYYY-MM-DD` and `--MM-DD`; its British version gives `DD-MM-YYYY` and `DD-MM`. | [G] 15147365; the leading space is [M] |
| Phone | as typed by the user, not normalised | [M] |
| Photo column | an address of the picture, not the picture | [M] |
| Label words (Home, Work, Mobile) | standard label words may follow the account's language; custom ones are free text | [M] |

A leading `=` or `+` in a cell is text. Never evaluate it.

### 2.7 Swedish accounts

| Fact | Mark |
|---|---|
| The Swedish import help page shows the template headers in **English**, with Swedish explanations. Birthday is `YYYY-MM-DD` or `--MM-DD`. Example of several labels: Swedish names joined with `:::`. | [G] 15147365 with `hl=sv` |
| Whether an **exported** file from a Swedish account has English headers: no source either way. From memory they are always English. | not found; [M] |
| Swedish header names for a Google export | not found |

Check with one export from a Swedish account. Do not invent Swedish names in the fixed profile; the general column recognition handles them if they appear.

### 2.8 vCard

| Fact | Mark |
|---|---|
| Version 3.0 (`VERSION:3.0`). | [T, search] secria.me, return2.net |
| Properties seen: `FN`, `N`, `NICKNAME`, `EMAIL;TYPE=…`, `TEL;TYPE=…`, `ADR`, `ORG` (organization;department), `TITLE`, `BDAY`, `URL`, `NOTE`, `PHOTO`, `CATEGORIES`. | [M]; `BDAY`, `PHOTO`, `CATEGORIES` also [T, search] |
| Custom labels use a property group: `item1.TEL:…` with `item1.X-ABLabel:…` on the next line. The reader must accept the `itemN.` prefix, also on `ORG` and `TITLE`. | [T, search] Fossify Contacts issues 187 and 218; Nextcloud Contacts issue 2560 |
| Other `X-` properties: `X-PHONETIC-FIRST-NAME`, `X-PHONETIC-MIDDLE-NAME`, `X-PHONETIC-LAST-NAME`, `X-FILE-AS`, `X-ABDATE` (events), `X-ABRELATEDNAMES` (relations). | [M]; a search found no Google sample with them |
| Standard Apple labels look like `_$!<HomePage>!$_`. Strip the wrapping. | [M] |
| Labels: `CATEGORIES:myContacts`, comma-separated, no star. | [T, search] Fossify 218, GrapheneOS 103 |
| Photo: `PHOTO` with an address on `lh*.googleusercontent.com`, sometimes base64, sometimes empty. | [T, search] Nextcloud Contacts issue 2299 |
| Birthday without a year: `BDAY:--MMDD` or with dashes. | [M] |
| Long lines are folded (next line starts with a space). | [M] |
| `UID` is not written, so a re-import has no stable key. | [M] |

**Gap in our plan:** the fixed `cards` table in `part-40.md` section 14.2 has no `categories` column. Labels in a vCard would be lost silently. Add `categories`, or send customers to Google CSV.

### 2.9 Google Takeout, another way

| Fact | Mark |
|---|---|
| `takeout.google.com`, choose "Contacts". The result is a zip file. | [T, search] university guides |
| Format: vCard by default. CSV is or was a choice. | [G] accounts help 3024190 for vCard; [T, search] for CSV |
| Folders under `Takeout/Contacts/`: `All Contacts`, `My Contacts`, `Starred in Android`. Each holds one `.vcf` or `.csv` and pictures as `.jpg`. | [T, search] journeybytes.com; Fairleigh Dickinson and Columbia university guides |
| Own labels as folders of their own. | [M] |
| "All Contacts" also holds people the user only e-mailed ("Other contacts"). | [T, search] |
| The pictures are not tied to their contact. | [T, search] Columbia guide |

The same person appears in several of these files. If a customer gives a Takeout zip, read **one** table: `My Contacts`, else `All Contacts`. Reading all of them makes duplicates. Folder names may follow the account's language [M].

### 2.10 What a hand export leaves out

| Left out | Mark |
|---|---|
| "Other contacts" (not under "Contacts"; they must be exported from that page, or by Takeout) | [M] |
| The pictures themselves (only an address in Google CSV and vCard) | [M]; two third-party guides disagree |
| The Workspace directory: colleagues and shared domain contacts | [M] |
| Contacts in the bin | [M] |
| Created and changed times, and any contact id | [T]: no such column in the header sets above |
| Fields beyond three e-mails and fixed phones in Outlook CSV | [M] |

With no id in the file, match a second import on e-mail, then phone, then name plus company.

## 3. API for reading

### 3.1 Hosts to allow

| Host | For | Mark |
|---|---|---|
| `accounts.google.com` | consent page (browser only) | [S] openid-configuration |
| `oauth2.googleapis.com` | token, refresh, revoke | [S] openid-configuration |
| `people.googleapis.com` | every People API call | [S] discovery file |
| `lh3.googleusercontent.com` | photos. Google's own example address uses it. Others, `lh4` to `lh6`, have been used too. | [S] for `lh3`; [M] for the rest |

`people.mtls.googleapis.com` exists for client certificates [S]; not needed. No per-tenant hosts. No redirects are documented; do not follow any.

### 3.2 OAuth 2

| Fact | Value | Mark |
|---|---|---|
| Authorize | `https://accounts.google.com/o/oauth2/v2/auth` | [S] |
| Token | `https://oauth2.googleapis.com/token` | [S] |
| Revoke | `https://oauth2.googleapis.com/revoke` | [S] |
| Flow | authorization code; PKCE `S256` supported | [S] |
| Client sign-in at the token address | `client_secret_post` or `client_secret_basic` | [S] |
| To get a refresh token | `access_type=offline`. Add `prompt=consent` to get one again; normally it comes only at the first consent. | [M]; the `prompt` part also [G] |
| Access token life | about one hour (`expires_in`) | [M] |
| Refresh token life, app in production | no fixed end. It dies when the user revokes it, after six months without use, or when time-based access ends. | [G] identity/protocols/oauth2 |
| Refresh token life, app in Testing | 7 days | [G] same page, and support.google.com/cloud 15549945 |
| Refresh tokens per Google account per client id | 100. The oldest stops without warning. | [G] same page |
| Refresh fails | HTTP 400 with `error: invalid_grant`: ask the user to connect again | [M] |
| The user can untick single scopes on the consent page. Check `scope` in the token answer. | | [M] |

### 3.3 Scopes

All start with `https://www.googleapis.com/auth/`. The words and the "opens" column are [S] (discovery file). The class column is **not** from Google's own list per scope.

| Scope | Consent text | Opens | Class |
|---|---|---|---|
| `contacts.readonly` | See and download your contacts | `people.connections.list`, `people.get`, `people.getBatchGet`, `people.searchContacts`, `contactGroups.list`, `.get`, `.batchGet` | sensitive [T, search: Nylas guide; README of jupe/address-labels] |
| `contacts.other.readonly` | See and download contact info automatically saved in your "Other contacts" | `otherContacts.list`, `.search`; also `people.get` | sensitive [T, search: Nylas guide] |
| `directory.readonly` | See and download your organization's Google Workspace directory | `people.listDirectoryPeople`, `.searchDirectoryPeople`; also `people.get` | sensitive [T, search: Nylas guide; an AutoGPT pull request] |

- Google's FAQ names the People API among the examples of sensitive scopes, and says restricted scopes are only those of Gmail, Drive and Fit. [G] support.google.com/cloud 13463817
- Sensitive only: no third-party security assessment. Restricted: assessment at least every 12 months. [G] same FAQ
- **Mixing matters.** If one Google project also asks for a *restricted* Drive or Gmail scope, the whole app needs the assessment. Keep the contacts connector free of these.
- **Ask for `contacts.readonly` only.** Never ask for `contacts`: it can edit and delete. Offer the other two as separate, later choices. Most companies do not want "Other contacts".
- To show which account is connected, `openid email` is enough. [M]
- A Workspace admin can block an app, or limit it to chosen scopes, whatever its verification state. [G] support.google.com/a 7281227 and 13152743. Show a clear text for this ("ask your Google administrator").

### 3.4 The calls

All [S], from the discovery file, revision 20261216. All are `GET`. Base: `https://people.googleapis.com/`.

| Call | Path | Page size (default / most) |
|---|---|---|
| `people.connections.list` | `v1/people/me/connections` | 100 / 1000 |
| `contactGroups.list` | `v1/contactGroups` | 30 / 1000 |
| `contactGroups.get` | `v1/contactGroups/{id}` | `maxMembers`, default 0 |
| `contactGroups.batchGet` | `v1/contactGroups:batchGet` | 200 names |
| `people.get` | `v1/people/{id}` | one |
| `people.getBatchGet` | `v1/people:batchGet` | 200 names |
| `otherContacts.list` | `v1/otherContacts` | 100 / 1000 |
| `people.listDirectoryPeople` | `v1/people:listDirectoryPeople` | 100 / 1000 |

Parameters of `people.connections.list`:

| Name | Notes |
|---|---|
| `resourceName` | in the path; only `people/me` is valid |
| `personFields` | required; comma-separated, see 3.5. Missing gives 400 (documented for `people.get`). |
| `pageSize` | 1 to 1000 |
| `pageToken` | from `nextPageToken`. No token in the answer means the last page. |
| `sortOrder` | `LAST_MODIFIED_ASCENDING` (default), `LAST_MODIFIED_DESCENDING`, `FIRST_NAME_ASCENDING`, `LAST_NAME_ASCENDING` |
| `sources` | repeated: `READ_SOURCE_TYPE_PROFILE`, `READ_SOURCE_TYPE_CONTACT`, `READ_SOURCE_TYPE_DOMAIN_CONTACT`, `READ_SOURCE_TYPE_OTHER_CONTACT`. Default: contact and profile. |
| `requestSyncToken` | `true` gives `nextSyncToken`, on the **last** page only |
| `syncToken` | only what changed since. Everything else must be the same as in the first call. |
| `requestMask.includeField` | an older way (`person.names`). Do not use it. |

- The answer: `connections[]`, `nextPageToken`, `nextSyncToken`, `totalItems` (use it for the count), `totalPeople` (deprecated).
- With a `pageToken` or `syncToken`, all other parameters must match the first call. Store the parameter set with the token.
- **Use `sources=READ_SOURCE_TYPE_CONTACT`.** The default mixes in what the other person put on their own Google profile (names, photos). The customer did not type that. (Advice, not a Google rule.)
- `otherContacts.list` uses `readMask`, not `personFields`. Valid with contact source: `emailAddresses`, `metadata`, `names`, `phoneNumbers`, `photos`. No organization, no labels. The answer has `otherContacts[]` and `totalSize`.
- `listDirectoryPeople` needs `readMask` and `sources`: `DIRECTORY_SOURCE_TYPE_DOMAIN_CONTACT` and/or `DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE`. Optional `mergeSources`: `DIRECTORY_MERGE_SOURCE_TYPE_CONTACT`. The answer has `people[]`.
- For a private Gmail account the directory call is reported to fail with 400 `FAILED_PRECONDITION`, "Must be a G Suite domain user". [T, search] AutoGPT pull request 14914. For customers, only domain contacts are of interest; domain profiles are colleagues.

### 3.5 Fields

**Every valid `personFields` value** (29) [S]:
`addresses`, `ageRanges`, `biographies`, `birthdays`, `calendarUrls`, `clientData`, `coverPhotos`, `emailAddresses`, `events`, `externalIds`, `genders`, `imClients`, `interests`, `locales`, `locations`, `memberships`, `metadata`, `miscKeywords`, `names`, `nicknames`, `occupations`, `organizations`, `phoneNumbers`, `photos`, `relations`, `sipAddresses`, `skills`, `urls`, `userDefined`.

`fileAses` ("File as") is a property of a person, but is **not** a valid value here. Do not ask for it.

Suggested set: `names,nicknames,emailAddresses,phoneNumbers,organizations,addresses,birthdays,biographies,urls,memberships,userDefined,relations,events,metadata`. Add `photos` only if pictures get a home.

Shapes [S]. Every field except `resourceName`, `etag` and `metadata` is a **list**; each entry has its own `metadata`.

| Field | Parts used | Notes |
|---|---|---|
| `resourceName` | text `people/{id}` | the id. It **can change** when an e-mail, phone or profile address linking the contact to a profile is added or removed. |
| `etag` | text | of the whole person |
| `metadata` | `sources[]`, `deleted`, `previousResourceNames[]`, `linkedPeopleResourceNames[]` | |
| `names` | `givenName`, `middleName`, `familyName`, `honorificPrefix`, `honorificSuffix`, `displayName`, `displayNameLastFirst`, `unstructuredName`, `phonetic…` | one entry per contact source. A one-word name has an empty `familyName`. `displayName` is formatted for the account's language. |
| `nicknames` | `value`, `type` | |
| `emailAddresses` | `value`, `type`, `formattedType`, `displayName` | types: home, work, other, or custom. List calls return at most 100. |
| `phoneNumbers` | `value`, `canonicalForm`, `type`, `formattedType` | `canonicalForm` is E.164. Types: home, work, mobile, homeFax, workFax, otherFax, pager, workMobile, workPager, main, googleVoice, other, or custom. At most 100. |
| `organizations` | `name`, `title`, `department`, `domain`, `current`, `type`, `startDate`, `endDate`, `location`, `jobDescription`, `symbol`, `costCenter`, `phoneticName` | |
| `addresses` | `formattedValue`, `streetAddress`, `extendedAddress`, `poBox`, `postalCode`, `city`, `region`, `country`, `countryCode`, `type` | |
| `birthdays` | `date` {`year`, `month`, `day`}, `text` | whole numbers. Year 0 = no year. `text` is free and unchecked. |
| `events` | `date`, `type` | anniversary, other, or custom |
| `biographies` | `value`, `contentType` (`TEXT_PLAIN`, `TEXT_HTML`) | this is the "Notes" box. One per contact source. |
| `urls` | `value`, `type` | |
| `relations` | `person` (a name, not a link), `type` | |
| `userDefined` | `key`, `value` | custom fields |
| `imClients` | `username`, `protocol`, `type` | |
| `memberships` | `contactGroupMembership` {`contactGroupResourceName`, `contactGroupId`} or `domainMembership` {`inViewerDomain`} | labels, by id |
| `photos` | `url`, `default` | see 3.7 |

Which value to take:

- `metadata.primary` is true on the main entry over all sources; exactly one entry of each non-empty field has it. `metadata.sourcePrimary` is the main one within a source. The order of a list is **not** guaranteed. So choose by `primary`, never by position. [S]
- Read `type`, not `formattedType`. The latter is translated to the account's language or `Accept-Language`. [S]
- `metadata.source.type`: `ACCOUNT`, `PROFILE`, `DOMAIN_PROFILE`, `CONTACT`, `OTHER_CONTACT`, `DOMAIN_CONTACT`. `metadata.source.id` is the id within that source. [S]
- `person.metadata.sources[]` also has `etag` and `updateTime` (UTC time text). This is the only changed time. There is no created time. [S]
- Good external id: the `id` of the `CONTACT` source, with `resourceName` beside it, because `resourceName` can change. That the source id stays the same is [M]. When a sync brings `previousResourceNames`, move the stored link to the new name. [S that the field exists for this]

### 3.6 Labels (contact groups)

| Fact | Mark |
|---|---|
| `contactGroups.list` returns `contactGroups[]`, `totalItems`, `nextPageToken`, `nextSyncToken`. Members are **not** included. | [S] |
| Each group: `resourceName` (`contactGroups/{id}`), `name`, `formattedName` (translated for system groups), `groupType` (`USER_CONTACT_GROUP`, `SYSTEM_CONTACT_GROUP`), `memberCount`, `etag`, `metadata.updateTime`, `metadata.deleted`, `clientData`. | [S] |
| `groupFields`: `clientData`, `groupType`, `memberCount`, `metadata`, `name`. Default: all but `clientData`. | [S] |
| Members come from `memberships` on each contact. No need to call `contactGroups.get`. | [S] |
| System groups `contactGroups/myContacts` and `contactGroups/starred` are in use. The others are deprecated: nobody can be added, only removed. | [G] contactGroups.members.modify; the first two also [S] |
| The others: `friends`, `family`, `coworkers`, `chatBusy`, `blocked`, `all`. | [M]; Google's Apps Script page names Family and Coworkers [G] |
| A contact always has at least one group. | [S] |

Import only `USER_CONTACT_GROUP` as tags. Offer `starred`, `friends`, `family`, `coworkers` when they have members. Drop `myContacts`. Decide on `groupType` and `resourceName`, never on the name.

### 3.7 Photos

| Fact | Mark |
|---|---|
| `photos[].url` is an address on Google's picture host. The example in the discovery file is on `lh3.googleusercontent.com`. | [S] |
| Size: add `?sz=200` to the address. | [S] |
| `default: true` means Google's own stand-in picture. Skip it. | [S] |
| No sign-in is needed to load the address, and it may stop working later. So fetch at once, and never store the address as the picture. | [M] |
| A `/contacts/` or `/cm/` form of the address, and its life | not found |

The CRM contact has no photo field, so the first version should not fetch pictures. Then the photo host need not be opened.

### 3.8 Changes since a time

| Fact | Mark |
|---|---|
| There is **no** "changed since" time. Only sync tokens. | [S] no such parameter exists |
| First read: `requestSyncToken=true`, read all pages, keep `nextSyncToken` from the last page. Next: same parameters plus `syncToken`. | [S] |
| Deleted contacts come back as a person with `metadata.deleted: true`. Only in sync answers. | [S] |
| Token life: 7 days after the **full** sync. | [S] discovery file |
| Whether a sync answer gives a token with a fresh 7 days: the text says "after the full sync", so plan for a full read at least every 6 days. One project reports 7 days from the sync that issued the token. | [S] text; [T, search] allodia-eu pull request 304 |
| Expired: an error with `google.rpc.ErrorInfo`, `reason: "EXPIRED_SYNC_TOKEN"`. Then read all, without `syncToken`. | [S] |
| HTTP status for it: **sources disagree.** Projects report **400** with status `FAILED_PRECONDITION`. Older copies of Google's page said 410. | [T, search] bdrolet/people pull request 8; [G] older people.connections.list page |
| `FAILED_PRECONDITION` is HTTP 400 in Google's error rules. | [S] `google/rpc/code.proto` |
| Changes can take several minutes to show in a sync. Do not use it to check something just written. | [S] |
| `contactGroups.list` has its own `syncToken`. Its life is not stated. | [S] |
| `otherContacts.list` has the same token rules. `listDirectoryPeople` has tokens too; no life is stated for it. | [S] |

Shape of the expired answer, for a fake (`message` and `domain` are [M]; the rest as above):

| Path | Value |
|---|---|
| HTTP status | 400 |
| `error.code` | 400 |
| `error.status` | `FAILED_PRECONDITION` |
| `error.message` | starts "Sync token is expired." |
| `error.details[].@type` | `type.googleapis.com/google.rpc.ErrorInfo` |
| `error.details[].reason` | `EXPIRED_SYNC_TOKEN` |
| `error.details[].domain` | `people.googleapis.com` |

Handling: any 400 or 410 to a call with a `syncToken` where a `details[].reason` is `EXPIRED_SYNC_TOKEN`, or any 410: start a full read. A full read shows no deletions, so compare the ids seen with the ids stored. Never treat a half-finished full read as proof of deletion.

Fit with our "changed since": the adapter must keep the token as its cursor. If the caller passes only a time, read all and compare `metadata.sources[].updateTime`.

### 3.9 Limits and the answer when hit

| Fact | Mark |
|---|---|
| The first page of a full sync has an **extra** quota. It is fixed and cannot be raised. Its size is not stated. Over it: 429. | [S] |
| Google says a client should generally do a full sync only once every few days per user. | [G] people.connections.list |
| "Critical read requests (Contact and Profile Reads)", metric `people.googleapis.com/critical_read_requests`, limit `CriticalReadsPerMinutePerProjectPerUser`, value 90 per minute per user. | [T, search] an error log of November 2022 on forum.pabbly.com. Check the console. |
| Current limits per project, cost of one list call, daily limit | not found. See "Quotas" for the People API in the Cloud console. |
| Body when hit: `error.code` 429, `error.status` `RESOURCE_EXHAUSTED`, `details[]` with `ErrorInfo`, `reason: "RATE_LIMIT_EXCEEDED"`, `domain: "googleapis.com"`, `metadata` with `consumer`, `service`, `quota_metric`, `quota_limit` (and `quota_limit_value`). | [S] for reason, domain, metadata (`error_reason.proto`) and for 429 = `RESOURCE_EXHAUSTED` (`code.proto`); `quota_limit_value` [T, search] |
| Some Workspace APIs answer 403 "rate limit exceeded" instead. Accept both. | [G] workspace quota overview |
| `Retry-After` header | not found. Use it if there, else wait 1, 2, 4 … up to 64 seconds with chance added. |

With 1000 contacts per page, 25,000 contacts are 25 calls. Speed is not a problem; repeated full reads are.

Other errors [S for the pairs of status and code]: 401 `UNAUTHENTICATED` (refresh once), 403 `PERMISSION_DENIED` (scope missing, API not switched on, or admin block: read `reason`), 404 `NOT_FOUND`, 400 `INVALID_ARGUMENT`, 500 and 503 (try again).

## 4. Settings worth bringing over

There are few.

| Setting | Where | Use | Mark |
|---|---|---|---|
| Labels | `contactGroups.list`, user groups | options of the tags field | [S] |
| Names of custom fields | distinct `userDefined[].key` over all contacts | suggest new fields | [S] |
| Custom type words | `type` of phones, e-mails, addresses | choose which number is the main one | [S] |
| Language | not in these calls; `locales` is asked for on `people/me` and needs a profile scope | skip | [M] |

Sort order and display choices of the web page are not in the API. [S] no such call.

## 5. Mapping to the CRM template

Checked in `templates/crm/objects`. On `contact`, only `last_name` is marked required in the JSON; `first_name` is not. Handle both cases below.

| API | Newer CSV | Older CSV | Outlook CSV | To |
|---|---|---|---|---|
| `names.givenName` (+ `middleName`) | `First Name`, `Middle Name` | `Given Name`, `Additional Name` | `First Name`, `Middle Name` | `contact.first_name` |
| `names.familyName` | `Last Name` | `Family Name` | `Last Name` | `contact.last_name` (required) |
| `emailAddresses`, primary | `E-mail 1 - Value` (or the one with `* `) | same | `E-mail Address` | `contact.email` |
| `phoneNumbers`, primary, `canonicalForm` else `value` | `Phone 1 - Value` | same | `Mobile Phone`, else `Business Phone`, `Primary Phone`, `Home Phone` | `contact.phone` |
| `organizations.title` | `Organization Title` | `Organization 1 - Title` | `Job Title` | `contact.job_title` |
| `organizations.name` | `Organization Name` | `Organization 1 - Name` | `Company` | `company.name`, and `contact.company` |
| `memberships` → group `name` | `Labels` | `Group Membership` | `Categories` | `contact.tags` (new options) |
| `biographies.value` | `Notes` | `Notes` | `Notes` | `note.body` with `note.contact` |
| `organizations.domain`, or a `urls` entry of type work | `Website n - Value` | same | `Web Page` | `company.website`, only when the company is new and the user agrees |
| `addresses` of type work | `Address n - Formatted` | same | `Business Address` | `company.address`, only when the contact has a company |
| the user who connected | – | – | – | `contact.owner` |

**Names that do not fit:**

- One-word name: Google puts it in the first name; the family name is empty. Put it in `last_name`, leave `first_name` empty. If a rule needs both, ask in the review.
- No name but a company (very common: "Acme AB" as a contact): make a `company` with the phone, e-mail and address, not a contact. A contact has no name to show.
- No name, only an e-mail or phone: propose the part before `@`, or the number, as `last_name`, and flag it for review.
- In the older CSV, `Name` can be split when the two parts are empty.

**No home in the template** (offer: a new field, or lines in one note):

| Data | What happens |
|---|---|
| Second and later e-mails and phones | `contact` has one of each. Keep them for duplicate checks; show them in a note or new fields. |
| Private address | `contact` has no address field |
| Birthday, other dates | no field. A birthday without a year is not a full date; use text if a field is made. |
| Photo | no field |
| Department, nickname, prefix, suffix, phonetic names, "File as" | no field |
| Relations, chat addresses, gender, custom fields | no field |
| `last_contacted` | Google has nothing for it. Leave empty. |
| Colleagues in the directory | not customers. Do not import. |

Tags: the template has fixed options (customer, partner, vip, newsletter, cold). Match label names to them where they are equal or a clear translation ("Kunder" → customer) and let the user confirm. The rest become new options.

Private contacts: an address book also holds family and doctors. Let the user choose by label **before** the import, and show the count for each label. Under data protection law, taking everything by default is a poor choice.

## 6. What the platform's owner must do before a live test

| Step | Facts | Mark |
|---|---|---|
| 1. Project | Make or choose a Google Cloud project and switch on the "People API". | [T] README of mheap/google-contacts-backup |
| 2. Consent screen | "Google Auth Platform": branding, audience "External", data access: add `contacts.readonly`. The console marks sensitive scopes here. This settles the class question in 3.3. | [T] README of jupe/address-labels; the mark [G] identity/protocols/oauth2/scopes |
| 3. Client | Type "Web application" with the exact redirect address of each environment. Store id and secret in the vault. | [M] |
| 4. Test users | In "Testing": at most 100, each added by hand. Tokens die after 7 days. | [G] cloud 15549945 |
| 5. Test data | One free Gmail account and, for the directory, one Workspace account. Put in Swedish letters, two numbers with the same label, a birthday without a year, a one-word name, own labels, a custom field. | advice |
| 6. Publish | Without verification: a warning page and at most 100 new users in all. | [G] cloud 13463817 |
| 7. Verification | Home page and privacy policy, public and on the same domain; domain shown as ours in Search Console; a reason for each scope; a video of the consent and the use. | [G] sensitive-scope-verification |
| 8. Waiting time | Up to 10 working days for sensitive scopes, 2 to 3 for branding. Allow for questions. | [G] cloud 13463817 and sensitive-scope-verification |
| 9. Security assessment (CASA) | Not needed for sensitive scopes only. | [G] cloud 13463817 |
| 10. Cost | Not found on a People API page. Google's Workspace pricing page says the standard level is free, without a billing account. Paid use above daily free amounts starts 1 April 2027, first for Gmail, Calendar and Drive; the People API is not named. | [G] workspace/guides/quota-pricing and quota-usage-tiers |

- Tokens given in "Testing" keep their 7 days after publishing. The testers must connect again. [G]
- An app used only inside our own Workspace ("Internal") needs no verification. It does not help with customers. [G]
- If the Google Sheets connector shares the project, both go through one review. Every new scope later means a new review [M]. Decide the full scope list once.
- **One file check that costs nothing and closes most open points:** export the test account as Google CSV, Outlook CSV and vCard, once in English and once in Swedish, and run Takeout once. This settles headers, encoding, byte order mark, labels and `X-` properties.

## 7. Official description and packages

For reading shapes only.

| What | Where | Licence | Mark |
|---|---|---|---|
| Discovery file (not OpenAPI), revision 20261216 | `https://people.googleapis.com/$discovery/rest?version=v1` | none stated in the file | [S] |
| The same, in the Node repository, revision 20251117 | `discovery/people-v1.json` in `googleapis/google-api-nodejs-client` | Apache-2.0 | [S] |
| npm `@googleapis/people` 12.0.1 (24 September 2026) | npm registry | Apache-2.0 | [S] |
| Python `google-api-python-client`, page `docs/dyn/people_v1.people.connections.html` | `googleapis/google-api-python-client` | Apache-2.0 [M] | [S] page |
| Error codes and reasons | `google/rpc/code.proto`, `google/api/error_reason.proto` in `googleapis/googleapis` | Apache-2.0 [M] | [S] files |

The adapter needs four `GET` calls. Plain HTTP through the gate is enough; no SDK.

Do not copy from Roundcube: it is GPL-3.0. Only its column names were looked at.

## 8. Sources

All on 21 December 2026.

**Opened, Google's own [S]:**

- `https://people.googleapis.com/$discovery/rest?version=v1`
- `https://accounts.google.com/.well-known/openid-configuration`
- `https://registry.npmjs.org/@googleapis/people` and the package 12.0.1
- On `raw.githubusercontent.com`: `googleapis/googleapis/master/google/rpc/code.proto`; `googleapis/googleapis/master/google/api/error_reason.proto`; `googleapis/google-api-nodejs-client/main/discovery/people-v1.json`; `googleapis/google-api-python-client/main/docs/dyn/people_v1.people.connections.html`

**Opened, third party [T]:**

- Package `google-contacts-csv` 0.2.0 from `static.crates.io` (field list and two sample files; the samples are cleaned by hand)
- On `raw.githubusercontent.com`: `roundcube/roundcubemail/master` files `program/lib/Roundcube/rcube_csv2vcard.php`, `program/localization/en_US/csv2vcard.inc`, `tests/src/Csv2vcard/gmail.csv`, `google.csv`, `outlook.csv`
- READMEs of `mheap/google-contacts-backup` and `jupe/address-labels`

**Could not be opened; only search summaries seen [G]:** `developers.google.com` and `support.google.com` are closed by this session's network settings.

- `https://support.google.com/contacts/answer/7199294` (export; also `hl=sv`)
- `https://support.google.com/contacts/answer/15147365` (import and template; `hl=en`, `en-GB`, `sv`)
- `https://support.google.com/accounts/answer/3024190` (Takeout)
- `https://support.google.com/cloud/answer/15549945` (audience, Testing) and `/13463817` (verification FAQ)
- `https://support.google.com/a/answer/7281227` and `/13152743` (admin control of apps)
- `https://developers.google.com/people/api/rest/v1/people.connections/list` and `/contactGroups.members/modify`
- `https://developers.google.com/identity/protocols/oauth2`, `/scopes`, and `/production-readiness/sensitive-scope-verification`
- `https://developers.google.com/workspace/guides/quota-overview`, `/quota-pricing`, `/quota-usage-tiers`

**Third party, only search summaries seen [T, search]:**

- GitHub: `roundcube/roundcubemail` pull request 10410; `bdrolet/people` pull request 8; `allodia-eu/email-calendar-sync-engine` pull request 304; `Significant-Gravitas/AutoGPT` pull request 14914; `FossifyOrg/Contacts` issues 187 and 218; `nextcloud/contacts` issues 2299 and 2560; `GrapheneOS/platform_packages_apps_Contacts` issue 103
- Nylas "Google verification and security assessment guide"; `forum.pabbly.com` error log (2022); `getinboxzero.com`; `secria.me`; `return2.net`; `googleappsmanual.blogspot.com` (2011); `journeybytes.com`; Takeout guides of Columbia and Fairleigh Dickinson universities

**Not found, for the builder to check:** the date the CSV headers changed; Google's own list of export headers; the Outlook CSV header row at a source; encoding and byte order mark of real files; headers of a Swedish account's export; the `X-` properties in a real vCard; today's quota numbers; the class of each scope on a Google page; the life of photo addresses.
