# Import data of the CRM template

What an import into this template needs to know beside the record types of `objects/`. The template itself does not read this folder: `tools/seed/template-intake.ts` does.

- `concepts.json`: which field holds which general concept of the header dictionary.
- `profiles/`: one file for each known system, saying what the columns of its export become.
- `fixtures/`: export files as these systems write them, with the values a careful person would want in the records. They measure the profiles.

## Fixtures

No real export file was available. Every person, organisation, sale and text in the files is invented; the domains and telephone numbers are only those set aside for examples and fiction.

| Path in `fixtures/` | What it is |
| --- | --- |
| `types.ts` | The shape of an export, its tables and its expected rows |
| `make/people.ts` | The invented people, organisations, sales and texts, and how several makers write them. Add to its end; what it gives already must not change |
| `make/frame.ts` | What every maker uses: a row with its cells and expected values, the values of links, options and owners, a table, CSV |
| `make/<system>.ts` | The exports of one system |
| `index.ts` | `EXPORTS`: every export |
| `files/<export>/` | The files, as written |
| `expected/<export>.jsonl` | One line for each row that gives a record: `table`, `row` (from 1), `sourceId`, `values`, `issues`, `missingRequired` and `limit` |

`files/` and `expected/` are written by a script and committed; never edit them by hand. After a change of a maker write them again:

    pnpm exec tsx templates/crm/intake/fixtures/write.ts

Without a change of a maker this changes nothing. `tools/seed/crm-exports.test.ts` checks every export of `EXPORTS` for itself (counts, links, expected values, safe texts, the same bytes), and `tools/seed/crm-exports-score.ts` measures an import against them.

Expected values are written from the invented person, not by the code of the import. The workspace is one in the United States with US dollars for an English export, one in Sweden with Swedish kronor for a Swedish one; both have the time zone Europe/Stockholm. An address is joined from its columns with a comma and a space in the order street, second line, city, state, postal code, country.

A column has no field (`to: null`) only for a reason a profile may give: the old system's own bookkeeping, a duplicate, a private matter, a number on another scale, or a second choice for a field that has its first. A column of the customer's own is marked `own: true`; no profile names it. The other columns, with what each fills, are those of `autobuild/steps/timpp-noted.json`.

### hubspot-en

Contacts, companies, deals and tasks give records. Tickets are left out by the profile. `van-service-log.csv` is a sheet of the customer's own and no export: no profile may take it.

- Two contacts belong to two companies: the cell holds two ids joined by `;`. The plan format has one link for one cell, so the whole cell becomes the key and finds nothing. These rows are marked `limit: 'ids-joined'`.
- `Close date` has a day and a time (`YYYY-MM-DD HH:mm`), `Due date` a day alone (`YYYY-MM-DD`). `Last contacted` is on the clock of the account, taken to be that of the workspace.
- The owner columns hold e-mail addresses. The notes do not say whether an export has the address or the name of the owner.
- `Loyalty card no` is an invented property of the customer's own.

Headers that do not come from the vendor's help pages:

| Table | Header | From |
| --- | --- | --- |
| companies | `Company owner` | the notes, marked [M] |
| contacts, deals, tasks | `Associated Company`, `Associated Company IDs` | the notes, marked [M] |
| contacts | `Last contacted`, `Lead status` | memory |
| contacts, companies | `State/Region` | memory |
| deals | `Currency`, `Deal description`, `Deal type` | memory |
| deals, tasks, tickets | `Associated Contact`, `Associated Contact IDs` | memory |
| tasks | `Assigned to`, `Priority`, `Task notes`, `Task status`, `Task type`, `Associated Deal`, `Associated Deal IDs` | memory |
| tickets | `Pipeline`, `Priority`, `Ticket description`, `Ticket name`, `Ticket owner`, `Ticket status` | memory |

The file names, the words of the choices (stages, lifecycle stages, statuses, priorities, task types) and the forms of dates and amounts come from memory too.

### hubspot-sv

The same system with its headers in Swedish, from a second account that counts in Swedish kronor. Contacts, companies, deals, leads and tasks give records. What is said of `hubspot-en` holds here too, two contacts with two companies included.

- The notes know Swedish names for few columns: `Post-ID` and `Record-ID` (each in some of the files), `Förnamn`, `Efternamn`, `E-post`, `Telefonnummer`, `Jobbtitel`, `Företagsnamn`, `Kontaktägare`, `Stängningsdatum` and `Belopp`. Every other header stays English, so labels of both languages stand in one file. No Swedish name was made up for them.
- The words the system gives are not translated (`Closed won`, `Completed`, `High`); those the customer wrote are Swedish (`Serviceavtal`, `Platsbesök bokat`).
- `Stängningsdatum` of a contact is the day the person became a customer. It is a day alone (`YYYY-MM-DD`), as `Due date` is; `Close date` and `Last contacted` have a time (`YYYY-MM-DD HH:mm`).
- Swedish telephone numbers are written with and without the country, all others with it.
- `Stamkundskort` is an invented property of the customer's own.

Headers that do not come from the vendor's help pages, beside those listed for `hubspot-en`:

| Table | Header | From |
| --- | --- | --- |
| deals | `Valuta` | memory |

The words of the choices of leads (stages, labels, types), the name of their pipeline, the employee ranges and the file names come from memory too.

### pipedrive-en

People, organizations, deals, activities and notes give records.

- **Links by name.** Files of people and deals name an organization and a person, not their ids. Two organizations are called `Marlpit Cleaning` (rows 34 and 45), and one person works at each. The plan can only give the name as the key, the same for both people; the load finds two records and leaves the link empty with the notice `ambiguous_reference`. The sale, the activities and the notes that name `Marlpit Cleaning` end the same way. Only a column with the id of the organization would tell them apart.
- **`Deal - Stage` and `Deal - Status`** fill `stage` together. A sale that is won or lost keeps the stage it had, so the status decides: `won` or `lost`. An open sale has the word of its stage: `Qualified`, `Proposal` and `Negotiation` are options of the template, every other word is a new option without the status in it. One won sale has no stage and one open sale no status.
- `Person - Name` holds the whole name. All but the last word is the first name; `von`, `van der` and the like belong to the last name.
- Dates are in the form the user chose, `MM/DD/YYYY`, with a time `MM/DD/YYYY HH:mm` on the clock of the workspace. The notes do not say which form or zone an export has.
- The owner columns hold e-mail addresses. The notes do not say whether an export has the address or the name of the user.
- Several labels in one cell are joined by a comma and a space. Of a person's labels `Customer`, `VIP`, `Partner` and `Newsletter` are options of the template.
- The text of notes is plain; the vendor also offers HTML.
- `Person - Key box code`, `Organization - Snow clearing` and `Deal - Paint colour` are invented fields of the customer's own.

No page of the vendor lists the headers. Those of the notes come from pages of third parties and are all marked [M] there. These come from memory alone:

| Table | Header |
| --- | --- |
| people | `Person - ID`, `Person - Phone - Mobile`, `Person - Owner` |
| organizations | `Organization - ID`, `Organization - Address`, `Organization - Label`, `Organization - Owner` |
| deals | `Deal - Lost time`, `Deal - Lost reason`, `Deal - Label` |
| activities, notes | every header, as listed below |

The notes have no header of activities and notes, so the list of the noted columns has none either. What each becomes:

| Table | Header | Goes to |
| --- | --- | --- |
| activities | `Activity - ID` | the id of the row |
| activities | `Activity - Subject` | `title` |
| activities | `Activity - Type` | `activity_type` |
| activities | `Activity - Due date` | `due` |
| activities | `Activity - Duration` | none: scale (hours and minutes, of every type; `call_seconds` means the seconds of a call) |
| activities | `Activity - Done` | `done` (`Done` or `To do`) |
| activities | `Activity - Marked as done time` | `completed_at` |
| activities | `Activity - Assigned to user` | `assignee`, `ownerId` |
| activities | `Activity - Priority` | `priority` |
| activities | `Activity - Note` | `description` |
| activities | `Activity - Add time` | none: system |
| notes | `Note - ID` | the id of the row |
| notes | `Note - Content` | `body` |
| notes | `Note - Add time` | none: system |
| notes | `Note - User` | `author`, `ownerId` |
| activities, notes | `Deal - ID` | `deal`, by the id |
| activities, notes | `Deal - Title` | none: duplicate |
| activities, notes | `Organization - Name` | `company`, by the name |
| activities, notes | `Person - Name` | `contact`, by the name |

An export of activities probably also has a due time and a location. They are in no fixture: no field takes them, and none of the reasons fits. `Person - Email - Work` (from the notes, marked [M]) and `Person - Phone - Work` (from memory), names some exports may have in place of `Person - Email` and `Person - Phone`, are in no fixture either. The file names, the words of the choices and the form of the amounts come from memory too.

### salesforce

One zip as the Data Export of the system writes it, one CSV an object, named by the object: `Account`, `Contact`, `Lead`, `Opportunity`, `Task` and `Note` give records; `User`, `Case` and `Event` are left out by the profile (`User` has names, e-mail and telephone like a list of people). Headers are the API names, the same in every language. Every value is in quotes.

- Ids are 18 invented characters behind the usual three of the object. Every link and owner is an id; an owner is a user of `User.csv`.
- Yes and no are `1` and `0`. A date is `YYYY-MM-DD`, a date and time `YYYY-MM-DD HH:mm:ss` in UTC without a sign.
- `IsWon` and `IsClosed` decide the stage of an opportunity before `StageName` does; `Installed and paid` is a stage of the customer's own that counts as won.
- `WhatId` of a task holds the id of an account or of an opportunity, and `ParentId` of a note that of an account, a contact or an opportunity. The plan cannot tell them apart: each link is expected, and only one finds a record.
- `Last_Site_Visit__c` is an invented field of the customer's own.
- Deleted rows and the newer notes (`ContentNote`) are in no fixture.

The headers were read in a type file of the API (the notes, 2.4), except these:

| Table | Header | From |
| --- | --- | --- |
| Lead | `MobilePhone`, `Fax`, `HasOptedOutOfEmail`, `DoNotCall` | the notes, marked [M] |
| Opportunity | `ContactId`, `ExpectedRevenue`, `TotalOpportunityQuantity`, `CurrencyIsoCode` | the notes, marked [M] |
| Task | `CompletedDateTime` | the notes, marked [M] |
| Task | `IsRecurrence`, `RecurrenceActivityId`, `RecurrenceStartDateOnly`, `RecurrenceEndDateOnly`, `RecurrenceTimeZoneSidKey`, `RecurrenceType`, `RecurrenceInterval`, `RecurrenceDayOfWeekMask`, `RecurrenceDayOfMonth`, `RecurrenceInstance`, `RecurrenceMonthOfYear`, `RecurrenceRegeneratedType` | memory |

The name of the zip, the yes and no form, the date forms and the words of the choices come from memory too.

### zoho-crm

One zip as the data backup writes it, one CSV a module: `Accounts_001`, `Contacts_001`, `Leads_001`, `Deals_001`, `Tasks_001` and `Notes_001` give records; `Calls_001` is left out by the profile. Headers are the field labels in English. A link and a user are two columns, the id (`.id`) and the name, which says the same.

- Ids of accounts and contacts are written with `zcrm_` in front, the others without; a link writes an id as its module does.
- Owners are user ids; the export has no list of users.
- Yes and no are `true` and `false`. A date is `YYYY-MM-DD`, a date and time `YYYY-MM-DD HH:mm:ss` on the clock of the account, taken to be that of the workspace. `Last Activity Time` of an account, contact, lead or deal fills a day: the day on that clock.
- `Related To.id` of a task and `Parent ID` of a note may hold the id of several modules: each link is expected, and only one finds a record.
- `Potential Name` is in no file: a profile accepts it as another name of `Deal Name`.
- `Last Site Visit` is an invented field of the customer's own.
- Deleted rows are in no fixture.

Every header comes from the notes, where all are marked [M] (only `Deal Name`, `Potential Name` and `Lead Owner` were confirmed as labels), except `Currency`, which is from memory. The names of the files and of the zip, the `zcrm_` prefix, the yes and no form, the date forms, the comma between tags and the words of the choices come from memory too.

### jobber

One CSV, `clients.csv`, one row a client and property. Every client is a contact.

- One client has two properties and so stands on two rows, each with its own `J-ID`; both are marked `limit: 'client-rows'`. A `J-ID` that ends in `_` has no property.
- Two clients are companies without a person's name: they have no `last_name`.
- One cell holds two e-mail addresses divided by a comma (`invalid_email`), one two telephone numbers divided by a semicolon (`invalid_phone`).
- The columns of the service address fill `address`, those of the billing address `billing_address`. `Account Balance` and `Note`, which only some accounts have, are not in the file.
- `CFT[Gate code]` and `CFT[Pet name]` are invented fields of the customer's own.

No header comes from memory: all are from the note (`jobber.md` 2.3, a third party's account of a real export). The file name, the tags joined by a comma, the words of titles, tags and lead sources and the form of `Created Date` come from memory.

### google-contacts-new and google-contacts-old

The newer and the older header set of Google's own CSV. The same invented address book is in every address book export: among it a contact known by one word, two that are a company only, and a colleague whose address is an Exchange path (`/o=…`, `invalid_email`).

- `Labels` and `Group Membership` hold names divided by ` ::: ` and fill `labels` as text.
- `Address n - Formatted` fills the address; its parts are the second choice.
- One cell holds two addresses and one two telephone numbers, divided by ` ::: `.
- `Kundnummer (egen)` is an invented field of the customer's own.

The note marks these headers [M] (from memory, not seen): `Language`, `Photo`, `IM 1 - Type`, `IM 1 - Service`, `IM 1 - Value`, `Event 1 - Type`, `Event 1 - Value`, `Event 2 - Type`, `Event 2 - Value`. The second of `Relation`, `Website`, `Event` and `Custom Field`, `Address 2`, and e-mails and telephones 4 and 5 follow the numbering of the note. The file names, the words of labels, priority and sensitivity, and the `* ` in front of a main address's label come from memory or the note's [M] rows.

### google-contacts-outlook, outlook-contacts-en, outlook-contacts-sv, outlook-contacts-web, outlook-contacts-web-sv

One table each, all for the profile `outlook-contacts`.

| Export | Form |
| --- | --- |
| `google-contacts-outlook` | Google's Outlook form: English, `Business Country` and `Home Country`, and the whole `Business Address`, `Home Address` and `Other Address` beside their parts |
| `outlook-contacts-en` | Classic, the 92 columns of the note and one of the customer's own, UTF-8 |
| `outlook-contacts-sv` | The same with the note's Swedish headers, in Windows-1252 |
| `outlook-contacts-web` | Web, the 61 columns and one of the customer's own, UTF-8 with a mark |
| `outlook-contacts-web-sv` | The web form with the Swedish headers the notes know for it (`Förnamn`, `Mellannamn`, `Efternamn`, `Titel`; `Suffix` is the same), the others English |

- A row with only a box number in one of the three addresses has no other part of that address, so the order of a box among the parts is not judged.
- `E-mail Type` is `EX` for the colleague inside Exchange.
- `more_phones` is joined in the order of the classic form in `google-contacts-outlook` too, whose file has these columns in another order: one profile table reads both.
- `Priority` and `Sensitivity` have their words in the language of the program: `Hög` and `Privat` in `outlook-contacts-sv`, `High` and `Private` in the English files.
- The notes know Google's Outlook form only as "reported as a Windows code page"; the file here is UTF-8.
- `Loyalty card` (`Stamkundskort`) is an invented field of the customer's own.

The note marks the list of Google's Outlook form [M] as a whole: every header of `google-contacts-outlook` is from the notes, marked [M], `Business Country`, `Home Country`, `Business Address`, `Home Address` and `Other Address` among them. The headers of the other four exports are from the note's lists. The file names, the forms of dates, `Sant` and `Falskt` for yes and no in a Swedish file, and the words of categories, priority and sensitivity come from memory.
