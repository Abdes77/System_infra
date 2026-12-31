# Import data of the CRM template

What an import into this template needs to know beside the record types of `objects/`. The template itself does not read this folder. The client and the worker take the profiles from `connected.ts`, and a profile that file does not name is used by nobody; `tools/seed/template-intake.ts` reads the concepts and the profiles of files for the tests.

- `concepts.json`: which field holds which general concept of the header dictionary.
- `profiles/`: one file for each known system, saying what the columns of its export become.
- `connected/`: one file for each platform read through its connection, saying what the columns of its objects become.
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

A column has no field (`to: null`) only for a reason a profile may give: the old system's own bookkeeping, a duplicate, a private matter, a number on another scale, or a second choice for a field that has its first. A column of the customer's own is marked `own: true`; no profile names it. The other columns, with what each fills, are those of `autobuild/archive/TIMPP/steps/timpp-noted.json`.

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

### vcard

One file, `contacts.vcf`, of 46 cards in the forms of version 2.1 (Outlook), 3.0 (Apple and Google) and 4.0, one card after the other. The address book is that of the other address book exports.

- Cards of 2.1 write letters outside ASCII and line breaks as quoted-printable with `CHARSET=windows-1252`; the line breaks of their notes are CR LF. The other versions are UTF-8, fold long lines and write a line break as `\n`.
- Two cards are a company without a person: their `N` is empty, Apple's says `X-ABShowAs:COMPANY`, and the one of version 2.1 has no `FN`. One card has a given name alone.
- `ORG` of version 3.0 has a department in some cards, and in Apple's others an empty second part. The cell is both parts joined.
- Two cards of version 4.0 write their telephone numbers as `tel:` addresses.
- A birthday stands with a year and without one: `--MMDD` in the cards of Google and of 4.0, the year 1604 with `X-APPLE-OMIT-YEAR` in Apple's; 2.1 has no such form. A few cards have a `UID`, most have none. `CATEGORIES`, a label of Apple and the lines of Outlook are there and no column holds them.
- One e-mail address is an Exchange path (`invalid_email`) and one telephone number is words (`invalid_phone`).
- No column is the customer's own: the columns are the reader's.

The forms come from the notes (`apple-icloud-contacts.md` 2.4 to 2.6, `google-contacts.md` 2.8, `outlook-contacts.md` 2.5); the file name, the `PRODID`, the `X-MS-OL-DESIGN` value and the order of the properties come from memory.

## Profiles

A profile is data: `profiles/<id>.json`, in the format of `profileSchema` of `@erp/intake`. Each has a section of its name here, and `tools/seed/crm-profiles.test.ts` holds the two against each other, against the record types of the template and against every fixture export. Whoever adds or changes a profile changes its section too:

- `### <table>` for each table that gives records, with every column the profile knows: the header as the vendor writes it, its other names, what it goes to and where the names come from. A column without a field says why: `none: system` (the old system's own bookkeeping), `none: duplicate` (says the same as a mapped column), `none: private` (nobody should import it unasked), `none: scale` (a number in a unit the field does not mean). Such a column is never filled and is shown to the person who imports.
- A table `Left out | Reason` of the tables that must not become records.
- `Limits:` with what the plan format cannot say for this system.

A column nobody names in a table a profile knows is not left alone: in a workspace that allows new fields the rules make one of it. That is right for the customer's own columns and wrong for a birthday, so private columns are named here even when the notes lack them.

"memory" in `From` means that no page of the notes has the name. Such a name is a further alias, a column of its own or a second choice for a field; it never goes before a name of the notes. The notes are in `docs/design/part-40-vendors/`; a name they mark [M] comes from a third party or from memory and was not seen at the vendor.

A connected profile, `connected/<source>.json` with the id `<source>-connected`, has a section of that name too, and `tools/seed/crm-connected.test.ts` holds it as above. Its columns are those of the source, so `From` names the file of `packages/server/src/intake` that writes them. Two words more say why a column has no field: `none: no place` (the template has no field or record type for it) and `none: open` (it has one, which a plan cannot fill from this column). Such a profile reads ids, never names: a link by `sourceId`, a person by the vendor’s id.


## hubspot

No real export file was available. Headers are the labels of the vendor's help pages, English or Swedish, as chosen for each export. A Swedish name stands here only where the notes know it, so an export with all headers in Swedish is recognised for contacts alone; its other tables come as tables nobody knows.

A table is known by `Record ID` and, for contacts, last name, e-mail, telephone number and owner; for companies, name, owner and create date; for deals, name, stage and amount; for leads, name and stage; for tasks, title, due date and create date. `Create date` and `Amount` keep out other systems that also write `Record ID` and `Deal stage`.

### contacts

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Record ID` | `Post-ID` | `sourceId` | `hubspot.md` 2.3 |
| `First name` | `Förnamn` | `first_name` | `hubspot.md` 2.3 |
| `Last name` | `Efternamn` | `last_name` | `hubspot.md` 2.3 |
| `Email` | `E-post` | `email` | `hubspot.md` 2.3 |
| `Phone number` | `Telefonnummer` | `phone` | `hubspot.md` 2.3 |
| `Mobile phone number` | | `mobile_phone` | `hubspot.md` 2.3 |
| `Job title` | `Jobbtitel` | `job_title` | `hubspot.md` 2.3 |
| `Company name` | `Företagsnamn` | `company_name` | `hubspot.md` 2.3 |
| `Contact owner` | `Kontaktägare` | `owner`, `ownerId` | `hubspot.md` 2.3 |
| `Lifecycle stage` | | `lifecycle_stage` | `hubspot.md` 2.3 |
| `Lead status` | | `lead_status` | memory |
| `Street address` | | `address` | `hubspot.md` 2.3 |
| `City` | | `address` | `hubspot.md` 2.3 |
| `State/Region` | | `address` | memory |
| `Postal code` | | `address` | `hubspot.md` 2.3 |
| `Country/Region` | | `address` | `hubspot.md` 2.3 |
| `Stängningsdatum` | `Close date` | `customer_since` | `hubspot.md` 2.3; `Close date` memory |
| `Last contacted` | | `last_contacted` | memory |
| `Associated Company IDs` | | `company` | `hubspot.md` 2.3, marked [M] |
| `Associated Company` | | none: duplicate | `hubspot.md` 2.3, marked [M] |
| `Unsubscribed from all email` | | `email_opt_out` | memory |
| `Primary Associated Company ID` | | `company` | memory |
| `Salutation` | | `salutation` | memory |
| `Fax number` | | `fax` | memory |
| `Website URL` | | `website` | memory |
| `Preferred language` | | `language` | memory |
| `Last activity date` | | `last_activity` | memory |
| `Date of birth` | | none: private | memory |
| `Gender` | | none: private | memory |
| `Marital status` | | none: private | memory |
| `Relationship status` | | none: private | memory |
| `Military status` | | none: private | memory |
| `School` | | none: private | memory |
| `Degree` | | none: private | memory |
| `Field of study` | | none: private | memory |
| `Graduation date` | | none: private | memory |
| `Last modified date` | | none: system | memory |
| `Create date` | | none: system | `hubspot.md` 2.3 |

### companies

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Record ID` | `Post-ID` | `sourceId` | `hubspot.md` 2.3 |
| `Company name` | | `name` | `hubspot.md` 2.3 |
| `Website URL` | | `website` | `hubspot.md` 2.3 |
| `Company domain name` | | `website` | `hubspot.md` 2.3 |
| `Phone number` | | `phone` | `hubspot.md` 2.3 |
| `Industry` | | `industry` | `hubspot.md` 2.3 |
| `Number of employees` | | `employees` | `hubspot.md` 2.3 |
| `Employee range` | | `employee_range` | `hubspot.md` 2.3 |
| `Annual revenue` | | `annual_revenue` | `hubspot.md` 2.3 |
| `Street address` | | `address` | `hubspot.md` 2.3 |
| `Street address 2` | | `address` | `hubspot.md` 2.3 |
| `City` | | `address` | `hubspot.md` 2.3 |
| `State/Region` | | `address` | memory |
| `Postal code` | | `address` | `hubspot.md` 2.3 |
| `Country/Region` | | `address` | `hubspot.md` 2.3 |
| `Description` | | `description` | `hubspot.md` 2.3 |
| `Owner` | `Company owner` | `owner`, `ownerId` | `hubspot.md` 2.3; `Company owner` marked [M] |
| `Type` | | `company_type` | memory |
| `Last activity date` | | `last_activity` | memory |
| `Last modified date` | | none: system | memory |
| `Create date` | | none: system | `hubspot.md` 2.3 |

### deals

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Record ID` | `Post-ID` | `sourceId` | `hubspot.md` 2.3 |
| `Deal name` | | `name` | `hubspot.md` 2.3 |
| `Deal stage` | | `stage` | `hubspot.md` 2.3 |
| `Pipeline` | | `pipeline` | `hubspot.md` 2.3 |
| `Amount` | `Belopp` | `amount` | `hubspot.md` 2.3 |
| `Currency` | `Currency code`, `Currency ISO code`, `Valuta` | `currency` | memory |
| `Close date` | | `expected_close` | `hubspot.md` 2.3 |
| `Deal owner` | | `owner`, `ownerId` | `hubspot.md` 2.3 |
| `Closed lost reason` | | `lost_reason` | `hubspot.md` 2.3 |
| `Deal description` | | `description` | memory |
| `Deal type` | | `deal_type` | memory |
| `Associated Company IDs` | | `company` | `hubspot.md` 2.3, marked [M] |
| `Associated Contact IDs` | | `contact` | memory |
| `Associated Company` | | none: duplicate | `hubspot.md` 2.3, marked [M] |
| `Associated Contact` | | none: duplicate | memory |
| `Deal probability` | | none: scale | `hubspot.md` 2.3 |
| `Is closed won` | | `stage` | memory |
| `Is closed lost` | | `stage` | memory |
| `Next step` | | `next_step` | memory |
| `Last activity date` | | `last_activity` | memory |
| `Amount in company currency` | | none: duplicate | memory |
| `Weighted amount` | | none: duplicate | memory |
| `Last modified date` | | none: system | memory |
| `Create date` | | none: system | `hubspot.md` 2.3 |

### leads

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Record ID` | `Post-ID` | `sourceId` | `hubspot.md` 2.3 |
| `Lead Name` | | `name` | `hubspot.md` 2.3 |
| `Lead Owner` | | `assignee`, `ownerId` | `hubspot.md` 2.3 |
| `Lead Pipeline` | | `pipeline` | `hubspot.md` 2.3 |
| `Lead Pipeline Stage` | | `status`, `old_status` | `hubspot.md` 2.3 |
| `Lead Label` | | `lead_label` | `hubspot.md` 2.3 |
| `Lead Type` | | `lead_type` | `hubspot.md` 2.3 |
| `Create date` | | none: system | `hubspot.md` 2.3 |

### tasks

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Record ID` | `Post-ID` | `sourceId` | `hubspot.md` 2.3 |
| `Task title` | | `title` | `hubspot.md` 2.3 |
| `Due date` | | `due` | `hubspot.md` 2.3 |
| `Assigned to` | | `assignee`, `ownerId` | memory |
| `Priority` | | `priority` | memory |
| `Task notes` | | `description` | memory |
| `Task status` | | `done`, `status` | memory |
| `Task type` | | `activity_type` | memory |
| `Associated Company IDs` | | `company` | `hubspot.md` 2.3, marked [M] |
| `Associated Contact IDs` | | `contact` | memory |
| `Associated Deal IDs` | | `deal` | memory |
| `Associated Company` | | none: duplicate | `hubspot.md` 2.3, marked [M] |
| `Associated Contact` | | none: duplicate | memory |
| `Associated Deal` | | none: duplicate | memory |
| `Create date` | | none: system | `hubspot.md` 2.3 |

| Left out | Reason |
| --- | --- |
| `tickets` | Support tickets: the CRM template has no record type for them. |
| `products` | A price list: the CRM template has no record type for products. |
| `line-items` | Lines of sales and quotes: without their quote they belong to no record of the CRM template. |
| `quotes` | Quotes: their export has no lines, and a quote of the CRM template numbers itself and is made of lines. |
| `property-definitions` | The list of all properties: it describes the fields of the old system and holds no record. |

The headers of the tables left out: `Name`, `SKU`, `Unit price`, `Unit cost`, `Billing frequency`, `Product type`, `Quantity`, `Unit discount` and `Net price` come from `hubspot.md` 2.3; those of tickets and quotes, and which columns products and line items share, come from memory. The list of all properties, which the note advises to ask for, is known by `Internal name`, its group and `Options`; the exact headers come from memory.

- `Website URL` fills `website`; without that column the domain name does.
- A stage or an industry becomes an option of the template only when the word is the same; `Closed won` is `won`, `Closed lost` is `lost`. Every other word becomes a new option. `Is closed won` and `Is closed lost` (from memory) decide before the stage does, so a won sale in a stage with a name of the customer's own is won. `Task status` fills `done` (only `Completed` is done) and keeps its word in `status`.
- `Lead Pipeline Stage` fills the lead's own `status`, whose options the inbox works with, so no word becomes a new one. `New`, `Qualified`, `Not a fit`, `Won` and `Lost` are options of the template; `Disqualified` is `not_a_fit`. Every other word, `Attempting` and `Connected` among them, gives no value and is reported with its row (`unknown_option`); the store then gives the lead `new`. The word itself is always kept in `old_status`, so a lead that was contacted can still be told from one that was not.
- An owner is found by the e-mail address. An export that writes names instead leaves the column open.
- Notes, calls, e-mails and meetings are in no export of this system.
- `Unsubscribed from all email` fills `email_opt_out`. The subscriptions to single kinds of mail have a column each with a name of the customer's own; the rules make fields of them.
- The company is found by `Associated Company IDs`; `Primary Associated Company ID` is read only in a file without that column.
- The date of birth, gender, marital, relationship and military status and the schooling are private and are not imported. An export of all properties has many more columns than the note lists; each filled one that nobody names becomes a new field.

Limits:

- ids-joined: a cell with several ids (`Associated Company IDs` and the like, divided by `;`) becomes one key that finds nothing; the record comes without that link.
- split-parent: a file over 1,000,000 rows arrives in parts; links to a table in parts are not made and stay open.
- missing-required: a contact without a last name, a company, deal or lead without a name, a deal without a stage and a task without a title are refused by the store.
- currency: the annual revenue of a company has no currency column, and a deal may lack one; the currency of the workspace is taken.

## pipedrive

No real export file was available. No page of the vendor lists the headers. They have the form `<Object> - <Field>`, in English only; whether an export follows the language of the user is not known.

A table is known by columns of its own object: for people, name, organization and owner; for organizations, name, address and owner; for deals, title, value and stage; for activities, subject, type and due date; for notes, content, user and add time. Ids are not required, since a list view exports only the columns shown.

### people

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Person - ID` | | `sourceId` | memory |
| `Person - Name` | | `first_name`, `last_name` | `pipedrive.md` "Column headers", marked [M] |
| `Person - Email` | | `email` | `pipedrive.md` "Column headers", marked [M] |
| `Person - Email - Work` | | `email` | `pipedrive.md` "Column headers", marked [M] |
| `Person - Phone` | | `phone` | `pipedrive.md` "Column headers", marked [M] |
| `Person - Phone - Work` | | `phone` | memory |
| `Person - Phone - Mobile` | | `mobile_phone` | memory |
| `Person - Organization` | | `company` | `pipedrive.md` "Column headers", marked [M] |
| `Person - Label` | `Person - Labels` | `tags` | `pipedrive.md` "Column headers", marked [M]; `Person - Labels` memory |
| `Person - Organization ID` | | `company` | memory |
| `Person - Email - Home` | | `email_2` | memory |
| `Person - Email - Other` | | `email_3` | memory |
| `Person - Phone - Home` | | `home_phone` | memory |
| `Person - Phone - Other` | | `other_phone` | memory |
| `Person - Job title` | | `job_title` | memory |
| `Person - Postal address` | | `address` | memory |
| `Person - Notes` | | `notes` | memory |
| `Person - Marketing status` | | `email_opt_out` | memory |
| `Person - Last activity date` | | `last_activity` | memory |
| `Person - Birthday` | | none: private | memory |
| `Person - First name` | | none: duplicate | memory |
| `Person - Last name` | | none: duplicate | memory |
| `Person - Person created` | | none: system | memory |
| `Person - Update time` | | none: system | memory |
| `Person - Visible to` | | none: system | memory |
| `Person - Owner` | | `owner`, `ownerId` | memory |
| `Person - Next activity date` | | none: system | memory |
| `Person - Open deals` | | none: system | memory |
| `Person - Closed deals` | | none: system | memory |
| `Person - Won deals` | | none: system | memory |
| `Person - Lost deals` | | none: system | memory |
| `Person - Total activities` | | none: system | memory |
| `Person - Done activities` | | none: system | memory |
| `Person - Activities to do` | | none: system | memory |
| `Person - Email messages count` | | none: system | memory |
| `Person - Last email received` | | none: system | memory |
| `Person - Last email sent` | | none: system | memory |

### organizations

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Organization - ID` | | `sourceId` | memory |
| `Organization - Name` | | `name` | `pipedrive.md` "Column headers", marked [M] |
| `Organization - Address` | | `address` | memory |
| `Organization - Label` | `Organization - Labels` | `tags` | memory |
| `Organization - Organization created` | | none: system | memory |
| `Organization - Update time` | | none: system | memory |
| `Organization - Visible to` | | none: system | memory |
| `Organization - Website` | | `website` | memory |
| `Organization - Industry` | | `industry` | memory |
| `Organization - Number of employees` | | `employees` | memory |
| `Organization - Annual revenue` | | `annual_revenue` | memory |
| `Organization - Last activity date` | | `last_activity` | memory |
| `Organization - Apartment/suite no of Address` | | none: duplicate | memory |
| `Organization - House number of Address` | | none: duplicate | memory |
| `Organization - Street/road name of Address` | | none: duplicate | memory |
| `Organization - District/sublocality of Address` | | none: duplicate | memory |
| `Organization - City/town/village/locality of Address` | | none: duplicate | memory |
| `Organization - State/county of Address` | | none: duplicate | memory |
| `Organization - Region of Address` | | none: duplicate | memory |
| `Organization - Country of Address` | | none: duplicate | memory |
| `Organization - ZIP/Postal code of Address` | | none: duplicate | memory |
| `Organization - Full/combined address of Address` | | none: duplicate | memory |
| `Organization - Owner` | | `owner`, `ownerId` | memory |
| `Organization - People` | | none: system | memory |
| `Organization - Next activity date` | | none: system | memory |
| `Organization - Open deals` | | none: system | memory |
| `Organization - Closed deals` | | none: system | memory |
| `Organization - Won deals` | | none: system | memory |
| `Organization - Lost deals` | | none: system | memory |
| `Organization - Total activities` | | none: system | memory |
| `Organization - Done activities` | | none: system | memory |
| `Organization - Activities to do` | | none: system | memory |
| `Organization - Email messages count` | | none: system | memory |

### deals

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Deal - ID` | | `sourceId` | `pipedrive.md` "Column headers", marked [M] |
| `Deal - Title` | | `name` | `pipedrive.md` "Column headers", marked [M] |
| `Deal - Value` | | `amount` | `pipedrive.md` "Column headers", marked [M] |
| `Deal - Currency` | `Currency`, `Currency code`, `Currency ISO code`, `Deal - Currency of Value` | `currency` | `pipedrive.md` "Column headers", marked [M]; the other names memory; `Deal - Currency of Value` memory |
| `Deal - Pipeline` | | `pipeline` | `pipedrive.md` "Column headers", marked [M] |
| `Deal - Stage` | | `stage` | `pipedrive.md` "Column headers", marked [M] |
| `Deal - Status` | | `stage` | `pipedrive.md` "Column headers", marked [M] |
| `Deal - Owner` | | `owner`, `ownerId` | `pipedrive.md` "Column headers", marked [M] |
| `Deal - Won time` | | `won_at` | `pipedrive.md` "Column headers", marked [M] |
| `Deal - Lost time` | | `lost_at` | memory |
| `Deal - Lost reason` | | `lost_reason` | memory |
| `Deal - Label` | `Deal - Labels` | `tags` | memory |
| `Deal - Expected close date` | | `expected_close` | `pipedrive.md` "Column headers", marked [M] |
| `Deal - Source Channel` | | `lead_source` | `pipedrive.md` "Column headers", marked [M] |
| `Organization - Name` | | `company` | `pipedrive.md` "Column headers", marked [M] |
| `Person - Name` | | `contact` | `pipedrive.md` "Column headers", marked [M] |
| `Deal - Update time` | | none: system | memory |
| `Deal - Visible to` | | none: system | memory |
| `Deal - Organization ID` | | `company` | memory |
| `Deal - Organization` | | `company` | memory |
| `Deal - Contact person ID` | | `contact` | memory |
| `Deal - Contact person` | | `contact` | memory |
| `Deal - Probability` | | `probability` | memory |
| `Deal - Last activity date` | | `last_activity` | memory |
| `Deal - Weighted value` | | none: duplicate | memory |
| `Deal - Currency of Weighted value` | | none: duplicate | memory |
| `Deal - Deal closed on` | | none: duplicate | memory |
| `Deal - Add time` | `Deal - Deal created` | none: system | `pipedrive.md` "Column headers", marked [M]; `Deal - Deal created` memory |
| `Deal - Next activity date` | | none: system | memory |
| `Deal - Last stage change` | | none: system | memory |
| `Deal - Total activities` | | none: system | memory |
| `Deal - Done activities` | | none: system | memory |
| `Deal - Activities to do` | | none: system | memory |
| `Deal - Email messages count` | | none: system | memory |

### activities

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Activity - ID` | | `sourceId` | memory |
| `Activity - Subject` | | `title` | memory |
| `Activity - Type` | | `activity_type` | memory |
| `Activity - Due date` | | `due` | memory |
| `Activity - Done` | | `done` | memory |
| `Activity - Marked as done time` | | `completed_at` | memory |
| `Activity - Assigned to user` | | `assignee`, `ownerId` | memory |
| `Activity - Priority` | | `priority` | memory |
| `Activity - Note` | | `description` | memory |
| `Deal - ID` | | `deal` | memory |
| `Deal - Title` | `Activity - Deal` | `deal` | memory |
| `Organization - Name` | `Activity - Organization` | `company` | memory |
| `Person - Name` | `Activity - Contact person` | `contact` | memory |
| `Activity - Duration` | | none: scale | memory |
| `Activity - Add time` | | none: system | memory |

### notes

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Note - ID` | | `sourceId` | memory |
| `Note - Content` | | `body` | memory |
| `Note - User` | | `author`, `ownerId` | memory |
| `Deal - ID` | | `deal` | memory |
| `Deal - Title` | | `deal` | memory |
| `Organization - Name` | | `company` | memory |
| `Person - Name` | | `contact` | memory |
| `Note - Add time` | | none: system | memory |

| Left out | Reason |
| --- | --- |
| `products` | A price list: the CRM template has no record type for products. |
| `projects` | Projects: the CRM template has no record type for them. |

The headers of the tables left out come from memory, by the pattern of the others. Without its entry the rules would make interactions of the projects.

- `Person - Email - Work` and `Person - Phone - Work` are taken when the plain column is not in the file.
- `Deal - Status` decides the stage of a deal that is won or lost; an open one has the word of its stage. A stage becomes an option of the template only when the word is the same, every other a new option. Deleted deals keep their stage too.
- Organizations and people are linked by the name columns of the notes. Only a file without them is read by `Deal - Organization ID`, `Deal - Contact person ID` or `Person - Organization ID`, or by the names in `Deal - Organization` and `Deal - Contact person`, all from memory. Of two with one name none is linked. A deal is linked by its id, without that column by its title.
- An owner or user is found by the e-mail address. An export that writes names instead leaves the column open.
- `Person - Marketing status` fills `email_opt_out`: only `Subscribed` may be written to. `No consent` and `Archived` count as opted out, because the vendor sends them no marketing either. The words come from memory.
- The parts of an address (`… of Address`) say the same as `Organization - Address`. A birthday is private and is not imported.
- `Next activity date` and the counts of deals, activities and messages stand in the usual list views (names from memory). They are sums of the old system and would be wrong the day after, so they are not imported.
- Leads are in no table of this profile: the note knows none of their headers. They go to the rules.
- A due time and a location of an activity are named by no page and go through the rules, like a field of the customer's own.

Limits:

- split-parent: when people, organizations or deals come in several files, links to them are not made and stay open.
- missing-required: a person known by one word (no last name), an organization without a name, a deal without a title or stage, an activity without a subject and a note without text are refused by the store.
- currency: a deals file without `Deal - Currency` takes the currency of the workspace.

## salesforce

No real export file was available. The headers are the API names of the full backup (Data Export), the same in every language. The labels of a report export are no aliases: such a file has no ids and another form of dates, and the Swedish labels of the note (2.5) are guesses for reports.

A table is known by `SystemModstamp` and columns of its own object, so a list of people from elsewhere is none of them. Three of these columns keep out tables that look alike: `MailingCity` the users and campaign members (both may have `LastName` and `AccountId`), `Website` the quotes and orders (both have `Name` and `BillingCity`), `IsPrivate` the posts of the feed (`Title`, `Body`, `ParentId`). An export made without one of them is not recognised and goes to the rules. Opportunities also need `IsWon`, which every full backup has: with `IsClosed` alone each won sale would be read as lost. Campaigns, campaign members and quotes need `SystemModstamp` too, events `WhoId` and `WhatId`, and cases `AccountId`, so that a calendar or a list of cases from elsewhere is not taken for this system. Users are known by `Username`, `IsActive` and `TimeZoneSidKey` or `UserType`: the first two alone are in the user list of many a program.

### accounts

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Id` | | `sourceId` | `salesforce.md` 2.4 |
| `Name` | | `name` | `salesforce.md` 2.4 |
| `Type` | | `company_type` | `salesforce.md` 2.4 |
| `ParentId` | | `parent_company` | `salesforce.md` 2.4 |
| `Industry` | | `industry` | `salesforce.md` 2.4 |
| `Phone` | | `phone` | `salesforce.md` 2.4 |
| `Fax` | | `fax` | `salesforce.md` 2.4 |
| `Website` | | `website` | `salesforce.md` 2.4 |
| `BillingStreet` | | `address` | `salesforce.md` 2.4 |
| `BillingCity` | | `address` | `salesforce.md` 2.4 |
| `BillingState` | | `address` | `salesforce.md` 2.4 |
| `BillingPostalCode` | | `address` | `salesforce.md` 2.4 |
| `BillingCountry` | | `address` | `salesforce.md` 2.4 |
| `BillingStateCode` | | none: duplicate | `salesforce.md` 2.4, marked [M] |
| `BillingCountryCode` | | none: duplicate | `salesforce.md` 2.4, marked [M] |
| `ShippingStreet` | | `shipping_address` | `salesforce.md` 2.4 |
| `ShippingCity` | | `shipping_address` | `salesforce.md` 2.4 |
| `ShippingState` | | `shipping_address` | `salesforce.md` 2.4 |
| `ShippingPostalCode` | | `shipping_address` | `salesforce.md` 2.4 |
| `ShippingCountry` | | `shipping_address` | `salesforce.md` 2.4 |
| `ShippingStateCode` | | none: duplicate | `salesforce.md` 2.4, marked [M] |
| `ShippingCountryCode` | | none: duplicate | `salesforce.md` 2.4, marked [M] |
| `AnnualRevenue` | | `annual_revenue` | `salesforce.md` 2.4 |
| `CurrencyIsoCode` | `Currency`, `Currency code`, `Currency ISO code` | `currency` | `salesforce.md` 2.4, marked [M]; the other names memory |
| `NumberOfEmployees` | | `employees` | `salesforce.md` 2.4 |
| `Description` | | `description` | `salesforce.md` 2.4 |
| `AccountSource` | | `lead_source` | `salesforce.md` 2.4 |
| `SicDesc` | | `industry_detail` | `salesforce.md` 2.4 |
| `OwnerId` | | `owner`, `ownerId` | `salesforce.md` 2.4 |
| `CreatedDate` | | none: system | `salesforce.md` 2.4 |
| `CreatedById` | | none: system | `salesforce.md` 2.4 |
| `LastModifiedDate` | | none: system | `salesforce.md` 2.4 |
| `LastModifiedById` | | none: system | `salesforce.md` 2.4 |
| `SystemModstamp` | | none: system | `salesforce.md` 2.4 |
| `IsDeleted` | | none: system | `salesforce.md` 2.4 |
| `LastActivityDate` | | `last_activity` | `salesforce.md` 2.4 |
| `RecordTypeId` | | none: system | `salesforce.md` 2.4, marked [M] |
| `MasterRecordId` | | none: system | `salesforce.md` 2.4 |
| `Jigsaw` | | none: system | `salesforce.md` 2.4 |
| `IsPersonAccount` | | `is_person` | `salesforce.md` 2.4, marked [M] |
| `PersonEmail` | | `email` | `salesforce.md` 2.4, marked [M] |
| `FirstName` | | none: duplicate | `salesforce.md` 2.4, marked [M] |
| `Site` | | `site` | memory |
| `Rating` | | `rating` | memory |
| `AccountNumber` | | `account_number` | memory |
| `Ownership` | | `ownership` | memory |
| `TickerSymbol` | | `ticker_symbol` | memory |
| `Sic` | | none: duplicate | memory |
| `MiddleName` | | none: duplicate | memory |
| `Suffix` | | none: duplicate | memory |
| `PersonBirthdate` | | none: private | memory |
| `PersonGenderIdentity` | | none: private | memory |
| `PersonPronouns` | | none: private | memory |
| `LastName` | | none: duplicate | `salesforce.md` 2.4, marked [M] |
| `BillingLatitude` | | none: system | memory |
| `BillingLongitude` | | none: system | memory |
| `BillingGeocodeAccuracy` | | none: system | memory |
| `ShippingLatitude` | | none: system | memory |
| `ShippingLongitude` | | none: system | memory |
| `ShippingGeocodeAccuracy` | | none: system | memory |
| `PhotoUrl` | | none: system | memory |
| `CleanStatus` | | none: system | memory |
| `JigsawCompanyId` | | none: system | memory |
| `LastViewedDate` | | none: system | memory |
| `LastReferencedDate` | | none: system | memory |

### contacts

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Id` | | `sourceId` | `salesforce.md` 2.4 |
| `AccountId` | | `company` | `salesforce.md` 2.4 |
| `Salutation` | | `salutation` | `salesforce.md` 2.4 |
| `FirstName` | | `first_name` | `salesforce.md` 2.4 |
| `LastName` | | `last_name` | `salesforce.md` 2.4 |
| `Name` | | none: duplicate | `salesforce.md` 2.4 |
| `Email` | | `email` | `salesforce.md` 2.4 |
| `Phone` | | `phone` | `salesforce.md` 2.4 |
| `MobilePhone` | | `mobile_phone` | `salesforce.md` 2.4 |
| `HomePhone` | | `home_phone` | `salesforce.md` 2.4 |
| `OtherPhone` | | `other_phone` | `salesforce.md` 2.4 |
| `Fax` | | `fax` | `salesforce.md` 2.4 |
| `Title` | | `job_title` | `salesforce.md` 2.4 |
| `Department` | | `department` | `salesforce.md` 2.4 |
| `ReportsToId` | | `reports_to` | `salesforce.md` 2.4 |
| `AssistantName` | | `assistant` | `salesforce.md` 2.4 |
| `AssistantPhone` | | `assistant_phone` | `salesforce.md` 2.4 |
| `Birthdate` | | none: private | `salesforce.md` 2.4 |
| `LeadSource` | | `lead_source` | `salesforce.md` 2.4 |
| `Description` | | `notes` | `salesforce.md` 2.4 |
| `MailingStreet` | | `address` | `salesforce.md` 2.4 |
| `MailingCity` | | `address` | `salesforce.md` 2.4 |
| `MailingState` | | `address` | `salesforce.md` 2.4 |
| `MailingPostalCode` | | `address` | `salesforce.md` 2.4 |
| `MailingCountry` | | `address` | `salesforce.md` 2.4 |
| `MailingStateCode` | | none: duplicate | `salesforce.md` 2.4, marked [M] |
| `MailingCountryCode` | | none: duplicate | `salesforce.md` 2.4, marked [M] |
| `OtherStreet` | | `other_address` | `salesforce.md` 2.4 |
| `OtherCity` | | `other_address` | `salesforce.md` 2.4 |
| `OtherState` | | `other_address` | `salesforce.md` 2.4 |
| `OtherPostalCode` | | `other_address` | `salesforce.md` 2.4 |
| `OtherCountry` | | `other_address` | `salesforce.md` 2.4 |
| `OtherStateCode` | | none: duplicate | `salesforce.md` 2.4, marked [M] |
| `OtherCountryCode` | | none: duplicate | `salesforce.md` 2.4, marked [M] |
| `HasOptedOutOfEmail` | | `email_opt_out` | `salesforce.md` 2.4 |
| `HasOptedOutOfFax` | | `fax_opt_out` | `salesforce.md` 2.4 |
| `DoNotCall` | | `do_not_call` | `salesforce.md` 2.4 |
| `IsEmailBounced` | | `email_bounced` | `salesforce.md` 2.4 |
| `EmailBouncedReason` | | none: system | `salesforce.md` 2.4 |
| `EmailBouncedDate` | | none: system | `salesforce.md` 2.4 |
| `IndividualId` | | none: system | `salesforce.md` 2.4 |
| `OwnerId` | | `owner`, `ownerId` | `salesforce.md` 2.4 |
| `CreatedDate` | | none: system | `salesforce.md` 2.4 |
| `CreatedById` | | none: system | `salesforce.md` 2.4 |
| `LastModifiedDate` | | none: system | `salesforce.md` 2.4 |
| `LastModifiedById` | | none: system | `salesforce.md` 2.4 |
| `SystemModstamp` | | none: system | `salesforce.md` 2.4 |
| `IsDeleted` | | none: system | `salesforce.md` 2.4 |
| `LastActivityDate` | | `last_activity` | `salesforce.md` 2.4 |
| `RecordTypeId` | | none: system | `salesforce.md` 2.4, marked [M] |
| `MasterRecordId` | | none: system | `salesforce.md` 2.4 |
| `Jigsaw` | | none: system | `salesforce.md` 2.4 |
| `GenderIdentity` | | none: private | memory |
| `Pronouns` | | none: private | memory |
| `MiddleName` | | `first_name` | memory |
| `Suffix` | | `name_suffix` | memory |
| `CurrencyIsoCode` | | none: system | `salesforce.md` 2.4, marked [M] |
| `MailingLatitude` | | none: system | memory |
| `MailingLongitude` | | none: system | memory |
| `MailingGeocodeAccuracy` | | none: system | memory |
| `OtherLatitude` | | none: system | memory |
| `OtherLongitude` | | none: system | memory |
| `OtherGeocodeAccuracy` | | none: system | memory |
| `PhotoUrl` | | none: system | memory |
| `CleanStatus` | | none: system | memory |
| `JigsawContactId` | | none: system | memory |
| `LastCURequestDate` | | none: system | memory |
| `LastCUUpdateDate` | | none: system | memory |
| `LastViewedDate` | | none: system | memory |
| `LastReferencedDate` | | none: system | memory |

### leads

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Id` | | `sourceId` | `salesforce.md` 2.4 |
| `Salutation` | | `salutation` | `salesforce.md` 2.4 |
| `FirstName` | | `name` | `salesforce.md` 2.4 |
| `LastName` | | `name` | `salesforce.md` 2.4 |
| `Name` | | none: duplicate | `salesforce.md` 2.4 |
| `Title` | | `job_title` | `salesforce.md` 2.4 |
| `Company` | | `company_name` | `salesforce.md` 2.4 |
| `Street` | | `address` | `salesforce.md` 2.4 |
| `City` | | `address` | `salesforce.md` 2.4 |
| `State` | | `address` | `salesforce.md` 2.4 |
| `PostalCode` | | `address` | `salesforce.md` 2.4 |
| `Country` | | `address` | `salesforce.md` 2.4 |
| `StateCode` | | none: duplicate | `salesforce.md` 2.4, marked [M] |
| `CountryCode` | | none: duplicate | `salesforce.md` 2.4, marked [M] |
| `Phone` | | `phone` | `salesforce.md` 2.4 |
| `MobilePhone` | | `mobile_phone` | `salesforce.md` 2.4, marked [M] |
| `Fax` | | `fax` | `salesforce.md` 2.4, marked [M] |
| `Email` | | `email` | `salesforce.md` 2.4 |
| `Website` | | `website` | `salesforce.md` 2.4 |
| `Description` | | `description` | `salesforce.md` 2.4 |
| `LeadSource` | | `source` | `salesforce.md` 2.4 |
| `Status` | | `status`, `old_status` | `salesforce.md` 2.4 |
| `Industry` | | `industry` | `salesforce.md` 2.4 |
| `Rating` | | `rating` | `salesforce.md` 2.4 |
| `AnnualRevenue` | | `annual_revenue` | `salesforce.md` 2.4 |
| `CurrencyIsoCode` | `Currency`, `Currency code`, `Currency ISO code` | `currency` | `salesforce.md` 2.4, marked [M]; the other names memory |
| `NumberOfEmployees` | | `employees` | `salesforce.md` 2.4 |
| `HasOptedOutOfEmail` | | `email_opt_out` | `salesforce.md` 2.4, marked [M] |
| `DoNotCall` | | `do_not_call` | `salesforce.md` 2.4, marked [M] |
| `IsConverted` | | `converted` | `salesforce.md` 2.4 |
| `ConvertedDate` | | `converted_at` | `salesforce.md` 2.4 |
| `ConvertedAccountId` | | `converted_company` | `salesforce.md` 2.4 |
| `ConvertedContactId` | | `converted_contact` | `salesforce.md` 2.4 |
| `ConvertedOpportunityId` | | `converted_deal` | `salesforce.md` 2.4 |
| `IsUnreadByOwner` | | none: system | `salesforce.md` 2.4 |
| `OwnerId` | | `assignee`, `ownerId` | `salesforce.md` 2.4 |
| `CreatedDate` | | none: system | `salesforce.md` 2.4 |
| `CreatedById` | | none: system | `salesforce.md` 2.4 |
| `LastModifiedDate` | | none: system | `salesforce.md` 2.4 |
| `LastModifiedById` | | none: system | `salesforce.md` 2.4 |
| `SystemModstamp` | | none: system | `salesforce.md` 2.4 |
| `IsDeleted` | | none: system | `salesforce.md` 2.4 |
| `LastActivityDate` | | `last_activity` | `salesforce.md` 2.4 |
| `RecordTypeId` | | none: system | `salesforce.md` 2.4, marked [M] |
| `MasterRecordId` | | none: system | `salesforce.md` 2.4 |
| `GenderIdentity` | | none: private | memory |
| `Pronouns` | | none: private | memory |
| `MiddleName` | | `name` | memory |
| `Suffix` | | `name` | memory |
| `Jigsaw` | | none: system | `salesforce.md` 2.4 |
| `Latitude` | | none: system | memory |
| `Longitude` | | none: system | memory |
| `GeocodeAccuracy` | | none: system | memory |
| `PhotoUrl` | | none: system | memory |
| `CleanStatus` | | none: system | memory |
| `JigsawContactId` | | none: system | memory |
| `IndividualId` | | none: system | memory |
| `LastViewedDate` | | none: system | memory |
| `LastReferencedDate` | | none: system | memory |

### opportunities

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Id` | | `sourceId` | `salesforce.md` 2.4 |
| `AccountId` | | `company` | `salesforce.md` 2.4 |
| `ContactId` | | `contact` | `salesforce.md` 2.4, marked [M] |
| `Name` | | `name` | `salesforce.md` 2.4 |
| `StageName` | | `stage` | `salesforce.md` 2.4 |
| `IsWon` | | `stage` | `salesforce.md` 2.4 |
| `IsClosed` | | `stage` | `salesforce.md` 2.4 |
| `Amount` | | `amount` | `salesforce.md` 2.4 |
| `CurrencyIsoCode` | `Currency`, `Currency code`, `Currency ISO code` | `currency` | `salesforce.md` 2.4, marked [M]; the other names memory |
| `Probability` | | `probability` | `salesforce.md` 2.4 |
| `CloseDate` | | `expected_close` | `salesforce.md` 2.4 |
| `Type` | | `deal_type` | `salesforce.md` 2.4 |
| `NextStep` | | `next_step` | `salesforce.md` 2.4 |
| `LeadSource` | | `lead_source` | `salesforce.md` 2.4 |
| `TotalOpportunityQuantity` | | `quantity` | `salesforce.md` 2.4, marked [M] |
| `Description` | | `description` | `salesforce.md` 2.4 |
| `OwnerId` | | `owner`, `ownerId` | `salesforce.md` 2.4 |
| `ForecastCategory` | | none: duplicate | `salesforce.md` 2.4 |
| `ForecastCategoryName` | | none: duplicate | `salesforce.md` 2.4 |
| `ExpectedRevenue` | | none: duplicate | `salesforce.md` 2.4, marked [M] |
| `FiscalYear` | | none: duplicate | `salesforce.md` 2.4 |
| `FiscalQuarter` | | none: duplicate | `salesforce.md` 2.4 |
| `CampaignId` | | none: system | `salesforce.md` 2.4 |
| `HasOpportunityLineItem` | | none: system | `salesforce.md` 2.4 |
| `Pricebook2Id` | | none: system | `salesforce.md` 2.4 |
| `CreatedDate` | | none: system | `salesforce.md` 2.4 |
| `CreatedById` | | none: system | `salesforce.md` 2.4 |
| `LastModifiedDate` | | none: system | `salesforce.md` 2.4 |
| `LastModifiedById` | | none: system | `salesforce.md` 2.4 |
| `SystemModstamp` | | none: system | `salesforce.md` 2.4 |
| `IsDeleted` | | none: system | `salesforce.md` 2.4 |
| `LastActivityDate` | | `last_activity` | `salesforce.md` 2.4 |
| `RecordTypeId` | | none: system | `salesforce.md` 2.4, marked [M] |
| `HasOpenActivity` | | none: system | memory |
| `HasOverdueTask` | | none: system | memory |
| `PushCount` | | none: system | memory |
| `LastStageChangeDate` | | none: system | memory |
| `LastAmountChangedHistoryId` | | none: system | memory |
| `LastCloseDateChangedHistoryId` | | none: system | memory |
| `LastViewedDate` | | none: system | memory |
| `LastReferencedDate` | | none: system | memory |

### tasks

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Id` | | `sourceId` | `salesforce.md` 2.4 |
| `WhoId` | | `contact` | `salesforce.md` 2.4 |
| `WhatId` | | `deal`, `company` | `salesforce.md` 2.4 |
| `AccountId` | | none: duplicate | `salesforce.md` 2.4 |
| `Subject` | | `title` | `salesforce.md` 2.4 |
| `ActivityDate` | | `due` | `salesforce.md` 2.4 |
| `Status` | | `status`, `done` | `salesforce.md` 2.4 |
| `IsClosed` | | `done` | `salesforce.md` 2.4 |
| `Priority` | | `priority` | `salesforce.md` 2.4 |
| `IsHighPriority` | | none: duplicate | `salesforce.md` 2.4 |
| `Description` | | `description` | `salesforce.md` 2.4 |
| `TaskSubtype` | | `activity_type` | `salesforce.md` 2.4 |
| `CallType` | | `call_direction` | `salesforce.md` 2.4 |
| `CallDurationInSeconds` | | `call_seconds` | `salesforce.md` 2.4 |
| `CallDisposition` | | `call_result` | `salesforce.md` 2.4 |
| `CallObject` | | none: system | `salesforce.md` 2.4 |
| `ReminderDateTime` | | `reminder` | `salesforce.md` 2.4 |
| `IsReminderSet` | | none: system | `salesforce.md` 2.4 |
| `IsArchived` | | none: system | `salesforce.md` 2.4 |
| `CompletedDateTime` | | `completed_at` | `salesforce.md` 2.4, marked [M] |
| `IsRecurrence` | | none: system | memory |
| `RecurrenceActivityId` | | none: system | memory |
| `RecurrenceStartDateOnly` | | none: system | memory |
| `RecurrenceEndDateOnly` | | none: system | memory |
| `RecurrenceTimeZoneSidKey` | | none: system | memory |
| `RecurrenceType` | | none: system | memory |
| `RecurrenceInterval` | | none: system | memory |
| `RecurrenceDayOfWeekMask` | | none: system | memory |
| `RecurrenceDayOfMonth` | | none: system | memory |
| `RecurrenceInstance` | | none: system | memory |
| `RecurrenceMonthOfYear` | | none: system | memory |
| `RecurrenceRegeneratedType` | | none: system | memory |
| `OwnerId` | | `assignee`, `ownerId` | `salesforce.md` 2.4 |
| `CreatedDate` | | none: system | `salesforce.md` 2.4 |
| `CreatedById` | | none: system | `salesforce.md` 2.4 |
| `LastModifiedDate` | | none: system | `salesforce.md` 2.4 |
| `LastModifiedById` | | none: system | `salesforce.md` 2.4 |
| `SystemModstamp` | | none: system | `salesforce.md` 2.4 |
| `IsDeleted` | | none: system | `salesforce.md` 2.4 |
| `LastActivityDate` | | none: system | `salesforce.md` 2.4 |
| `RecordTypeId` | | none: system | `salesforce.md` 2.4, marked [M] |
| `CurrencyIsoCode` | | none: system | `salesforce.md` 2.4, marked [M] |

### notes

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Id` | | `sourceId` | `salesforce.md` 2.4 |
| `ParentId` | | `company`, `contact`, `deal` | `salesforce.md` 2.4 |
| `Title` | | `body` | `salesforce.md` 2.4 |
| `Body` | | `body` | `salesforce.md` 2.4 |
| `IsPrivate` | | `private` | `salesforce.md` 2.4 |
| `OwnerId` | | `author`, `ownerId` | `salesforce.md` 2.4 |
| `CreatedDate` | | none: system | `salesforce.md` 2.4 |
| `CreatedById` | | none: system | `salesforce.md` 2.4 |
| `LastModifiedDate` | | none: system | `salesforce.md` 2.4 |
| `LastModifiedById` | | none: system | `salesforce.md` 2.4 |
| `SystemModstamp` | | none: system | `salesforce.md` 2.4 |
| `IsDeleted` | | none: system | `salesforce.md` 2.4 |
| `LastActivityDate` | | none: system | `salesforce.md` 2.4 |
| `RecordTypeId` | | none: system | `salesforce.md` 2.4, marked [M] |

| Left out | Reason |
| --- | --- |
| `users` | The users of the old system: they look like a list of people, and old staff must never become contacts. |
| `cases` | Support cases: the CRM template has no record type for them. |
| `events` | Calendar events: they are not taken over as records. |
| `campaigns` | Marketing campaigns: the CRM template has no record type for them. |
| `campaign-members` | Who was in which campaign: without campaigns it belongs to no record of the CRM template. |
| `quotes` | Quotes: they are not taken over, and a quote of the CRM template numbers itself and is made of lines. |
| `individuals` | Privacy records of people who are contacts or leads too: as records they would be the same people again. |
| `groups` | Groups and queues of the users of the old system: neither companies nor people. |

The headers that recognise the tables left out, and the reasons to leave them out, rest on memory of the API for campaigns, campaign members, quotes, individuals and groups.

- `IsWon` decides the stage of an opportunity first, then `IsClosed` (lost); else `StageName` does.
- A task is done by `IsClosed`, without it by the word `Completed` in `Status`.
- `Status` fills the lead's own `status`, whose options the inbox works with, so no word becomes a new one. `New`, `Qualified`, `Not a fit`, `Won` and `Lost` are options of the template; `Open - Not Contacted` is `new`, `Closed - Converted` is `qualified` (it became a contact and perhaps a sale, not a sale that is won; `converted` and its links say the rest), `Closed - Not Converted` is `lost`, `Unqualified` is `not_a_fit`. Every other word, `Working - Contacted` among them, gives no value and is reported with its row (`unknown_option`); the store then gives the lead `new`. The word itself is always kept in `old_status`, so a lead that was contacted can still be told from one that was not.
- The address of a lead fills its own `address`, a text of one line and at most 500 signs. A longer one is reported (`too_long`). The plan format cannot join the lines of a `Street` of several lines: the address keeps its line breaks, which that field does not take.
- Times of day are UTC.
- `MiddleName` and `Suffix` (from memory) are there only when the company switched them on; a middle name joins the first name.
- The places on a map, the address of the picture, the state of data cleaning and the times of the last look are in every full backup and are the old system's own (names from memory).
- Birth dates, gender identity and pronouns are private and are not imported, those of person accounts included.
- `HasOptedOutOfFax` of a lead and the opt-outs of a person account (`PersonHasOptedOutOfEmail`, `PersonDoNotCall`) have no field of their own here; the rules make one of them.

Limits:

- mixed-ids: `WhatId` of a task and `ParentId` of a note may name records of several types, and `WhoId` of a task a lead, for which a task has no field; each link is tried, and the notices of those that find nothing are false alarms.
- split-parent: when a table that links point at comes in several files, those links are not made and stay open.
- missing-required: a contact without a last name, a lead or account without a name, an opportunity without a name or stage, a task without a subject and a note without title and text are refused by the store.
- row-filter: converted leads and private notes are not left out; the fields `converted` and `private` mark them.
- currency: without `CurrencyIsoCode` an amount takes the currency of the workspace.

## zoho-crm

No real export file was available. The headers are the field labels in English; a customer who renamed a field, or whose account is in another language, exports other headers, and no label was translated.

A table is known by `Record Id` and columns of its own module: accounts, leads and tasks by the name column of their owner, contacts by `Account Name` (HubSpot has a `Contact owner` too), deals by `Stage` and `Closing Date`, which this system demands of every deal. No `.id` column is needed, since the note could not confirm their headers.

### accounts

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Record Id` | | `sourceId` | `zoho-crm.md` 2.4, marked [M] |
| `Account Owner.id` | | `owner`, `ownerId` | `zoho-crm.md` 2.4, marked [M] |
| `Account Owner` | | none: duplicate | `zoho-crm.md` 2.4, marked [M] |
| `Created By.id` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Created By` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Modified By.id` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Modified By` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Created Time` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Modified Time` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Last Activity Time` | | `last_activity` | `zoho-crm.md` 2.4, marked [M] |
| `Tag` | | `tags` | `zoho-crm.md` 2.4, marked [M] |
| `Description` | | `description` | `zoho-crm.md` 2.4, marked [M] |
| `Rating` | | `rating` | `zoho-crm.md` 2.4, marked [M] |
| `Account Name` | | `name` | `zoho-crm.md` 2.4, marked [M] |
| `Phone` | | `phone` | `zoho-crm.md` 2.4, marked [M] |
| `Account Site` | | `site` | `zoho-crm.md` 2.4, marked [M] |
| `Fax` | | `fax` | `zoho-crm.md` 2.4, marked [M] |
| `Parent Account.id` | | `parent_company` | `zoho-crm.md` 2.4, marked [M] |
| `Parent Account` | | `parent_company` (a duplicate, read only when the id column is missing) | `zoho-crm.md` 2.4, marked [M] |
| `Website` | | `website` | `zoho-crm.md` 2.4, marked [M] |
| `Account Number` | | `account_number` | `zoho-crm.md` 2.4, marked [M] |
| `Ticker Symbol` | | `ticker_symbol` | `zoho-crm.md` 2.4, marked [M] |
| `Account Type` | | `company_type` | `zoho-crm.md` 2.4, marked [M] |
| `Ownership` | | `ownership` | `zoho-crm.md` 2.4, marked [M] |
| `Industry` | | `industry` | `zoho-crm.md` 2.4, marked [M] |
| `Employees` | | `employees` | `zoho-crm.md` 2.4, marked [M] |
| `Annual Revenue` | | `annual_revenue` | `zoho-crm.md` 2.4, marked [M] |
| `SIC Code` | | `industry_detail` | `zoho-crm.md` 2.4, marked [M] |
| `Billing Street` | | `address` | `zoho-crm.md` 2.4, marked [M] |
| `Billing City` | | `address` | `zoho-crm.md` 2.4, marked [M] |
| `Billing State` | | `address` | `zoho-crm.md` 2.4, marked [M] |
| `Billing Code` | | `address` | `zoho-crm.md` 2.4, marked [M] |
| `Billing Country` | | `address` | `zoho-crm.md` 2.4, marked [M] |
| `Shipping Street` | | `shipping_address` | `zoho-crm.md` 2.4, marked [M] |
| `Shipping City` | | `shipping_address` | `zoho-crm.md` 2.4, marked [M] |
| `Shipping State` | | `shipping_address` | `zoho-crm.md` 2.4, marked [M] |
| `Shipping Code` | | `shipping_address` | `zoho-crm.md` 2.4, marked [M] |
| `Currency` | `Currency Code`, `Currency ISO Code` | `currency` | memory |
| `Shipping Country` | | `shipping_address` | `zoho-crm.md` 2.4, marked [M] |
| `Exchange Rate` | | none: system | memory |

### contacts

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Record Id` | | `sourceId` | `zoho-crm.md` 2.4, marked [M] |
| `Contact Owner.id` | | `owner`, `ownerId` | `zoho-crm.md` 2.4, marked [M] |
| `Contact Owner` | | none: duplicate | `zoho-crm.md` 2.4, marked [M] |
| `Created By.id` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Created By` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Modified By.id` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Modified By` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Created Time` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Modified Time` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Last Activity Time` | | `last_activity` | `zoho-crm.md` 2.4, marked [M] |
| `Tag` | | `tags` | `zoho-crm.md` 2.4, marked [M] |
| `Description` | | `notes` | `zoho-crm.md` 2.4, marked [M] |
| `Lead Source` | | `lead_source` | `zoho-crm.md` 2.4, marked [M] |
| `First Name` | | `first_name` | `zoho-crm.md` 2.4, marked [M] |
| `Last Name` | | `last_name` | `zoho-crm.md` 2.4, marked [M] |
| `Account Name.id` | | `company` | `zoho-crm.md` 2.4, marked [M] |
| `Account Name` | | `company` (a duplicate, read only when the id column is missing) | `zoho-crm.md` 2.4, marked [M] |
| `Vendor Name` | | `vendor` | `zoho-crm.md` 2.4, marked [M] |
| `Vendor Name.id` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Email` | | `email` | `zoho-crm.md` 2.4, marked [M] |
| `Secondary Email` | | `email_2` | `zoho-crm.md` 2.4, marked [M] |
| `Title` | | `job_title` | `zoho-crm.md` 2.4, marked [M] |
| `Department` | | `department` | `zoho-crm.md` 2.4, marked [M] |
| `Phone` | | `phone` | `zoho-crm.md` 2.4, marked [M] |
| `Home Phone` | | `home_phone` | `zoho-crm.md` 2.4, marked [M] |
| `Other Phone` | | `other_phone` | `zoho-crm.md` 2.4, marked [M] |
| `Fax` | | `fax` | `zoho-crm.md` 2.4, marked [M] |
| `Mobile` | | `mobile_phone` | `zoho-crm.md` 2.4, marked [M] |
| `Date of Birth` | | none: private | `zoho-crm.md` 2.4, marked [M] |
| `Assistant` | | `assistant` | `zoho-crm.md` 2.4, marked [M] |
| `Asst Phone` | | `assistant_phone` | `zoho-crm.md` 2.4, marked [M] |
| `Email Opt Out` | | `email_opt_out` | `zoho-crm.md` 2.4, marked [M] |
| `Skype ID` | | `skype` | `zoho-crm.md` 2.4, marked [M] |
| `Salutation` | | `salutation` | `zoho-crm.md` 2.4, marked [M] |
| `Twitter` | | `twitter` | `zoho-crm.md` 2.4, marked [M] |
| `Reporting To.id` | | `reports_to` | `zoho-crm.md` 2.4, marked [M] |
| `Reporting To` | | none: duplicate | `zoho-crm.md` 2.4, marked [M] |
| `Mailing Street` | | `address` | `zoho-crm.md` 2.4, marked [M] |
| `Mailing City` | | `address` | `zoho-crm.md` 2.4, marked [M] |
| `Mailing State` | | `address` | `zoho-crm.md` 2.4, marked [M] |
| `Mailing Zip` | | `address` | `zoho-crm.md` 2.4, marked [M] |
| `Mailing Country` | | `address` | `zoho-crm.md` 2.4, marked [M] |
| `Other Street` | | `other_address` | `zoho-crm.md` 2.4, marked [M] |
| `Other City` | | `other_address` | `zoho-crm.md` 2.4, marked [M] |
| `Other State` | | `other_address` | `zoho-crm.md` 2.4, marked [M] |
| `Other Zip` | | `other_address` | `zoho-crm.md` 2.4, marked [M] |
| `Unsubscribed Mode` | | none: duplicate | memory |
| `Unsubscribed Time` | | none: duplicate | memory |
| `Full Name` | | none: duplicate | memory |
| `Other Country` | | `other_address` | `zoho-crm.md` 2.4, marked [M] |
| `Currency` | | none: system | memory |
| `Exchange Rate` | | none: system | memory |

### leads

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Record Id` | | `sourceId` | `zoho-crm.md` 2.4, marked [M] |
| `Lead Owner.id` | | `assignee`, `ownerId` | `zoho-crm.md` 2.4, marked [M] |
| `Lead Owner` | | none: duplicate | `zoho-crm.md` 2.4, marked [M] |
| `Created By.id` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Created By` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Modified By.id` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Modified By` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Created Time` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Modified Time` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Last Activity Time` | | `last_activity` | `zoho-crm.md` 2.4, marked [M] |
| `Tag` | | `tags` | `zoho-crm.md` 2.4, marked [M] |
| `Description` | | `description` | `zoho-crm.md` 2.4, marked [M] |
| `Company` | | `company_name` | `zoho-crm.md` 2.4, marked [M] |
| `First Name` | | `name` | `zoho-crm.md` 2.4, marked [M] |
| `Last Name` | | `name` | `zoho-crm.md` 2.4, marked [M] |
| `Title` | | `job_title` | `zoho-crm.md` 2.4, marked [M] |
| `Email` | | `email` | `zoho-crm.md` 2.4, marked [M] |
| `Secondary Email` | | `email_2` | `zoho-crm.md` 2.4, marked [M] |
| `Phone` | | `phone` | `zoho-crm.md` 2.4, marked [M] |
| `Fax` | | `fax` | `zoho-crm.md` 2.4, marked [M] |
| `Mobile` | | `mobile_phone` | `zoho-crm.md` 2.4, marked [M] |
| `Website` | | `website` | `zoho-crm.md` 2.4, marked [M] |
| `Lead Source` | | `source` | `zoho-crm.md` 2.4, marked [M] |
| `Lead Status` | | `status`, `old_status` | `zoho-crm.md` 2.4, marked [M] |
| `Industry` | | `industry` | `zoho-crm.md` 2.4, marked [M] |
| `No. of Employees` | | `employees` | `zoho-crm.md` 2.4, marked [M] |
| `Annual Revenue` | | `annual_revenue` | `zoho-crm.md` 2.4, marked [M] |
| `Rating` | | `rating` | `zoho-crm.md` 2.4, marked [M] |
| `Email Opt Out` | | `email_opt_out` | `zoho-crm.md` 2.4, marked [M] |
| `Skype ID` | | `skype` | `zoho-crm.md` 2.4, marked [M] |
| `Salutation` | | `salutation` | `zoho-crm.md` 2.4, marked [M] |
| `Twitter` | | `twitter` | `zoho-crm.md` 2.4, marked [M] |
| `Street` | | `address` | `zoho-crm.md` 2.4, marked [M] |
| `City` | | `address` | `zoho-crm.md` 2.4, marked [M] |
| `State` | | `address` | `zoho-crm.md` 2.4, marked [M] |
| `Zip Code` | | `address` | `zoho-crm.md` 2.4, marked [M] |
| `Currency` | `Currency Code`, `Currency ISO Code` | `currency` | memory |
| `Unsubscribed Mode` | | none: duplicate | memory |
| `Unsubscribed Time` | | none: duplicate | memory |
| `Full Name` | | none: duplicate | memory |
| `Is Converted` | | `converted` | memory |
| `Converted Date Time` | | `converted_at` | memory |
| `Converted Account.id` | | `converted_company` | memory |
| `Converted Account` | | none: duplicate | memory |
| `Converted Contact.id` | | `converted_contact` | memory |
| `Converted Contact` | | none: duplicate | memory |
| `Converted Deal.id` | | `converted_deal` | memory |
| `Converted Deal` | | none: duplicate | memory |
| `Country` | | `address` | `zoho-crm.md` 2.4, marked [M] |
| `Exchange Rate` | | none: system | memory |

### deals

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Record Id` | | `sourceId` | `zoho-crm.md` 2.4, marked [M] |
| `Deal Owner.id` | `Potential Owner.id` | `owner`, `ownerId` | `zoho-crm.md` 2.4, marked [M]; `Potential Owner.id` memory |
| `Deal Owner` | `Potential Owner` | none: duplicate | `zoho-crm.md` 2.4, marked [M]; `Potential Owner` memory |
| `Created By.id` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Created By` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Modified By.id` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Modified By` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Created Time` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Modified Time` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Last Activity Time` | | `last_activity` | `zoho-crm.md` 2.4, marked [M] |
| `Tag` | | `tags` | `zoho-crm.md` 2.4, marked [M] |
| `Description` | | `description` | `zoho-crm.md` 2.4, marked [M] |
| `Amount` | | `amount` | `zoho-crm.md` 2.4, marked [M] |
| `Currency` | `Currency code`, `Currency ISO code` | `currency` | memory; the other names memory |
| `Deal Name` | `Potential Name` | `name` | `zoho-crm.md` 2.4, marked [M] |
| `Closing Date` | | `expected_close` | `zoho-crm.md` 2.4, marked [M] |
| `Account Name.id` | | `company` | `zoho-crm.md` 2.4, marked [M] |
| `Account Name` | | `company` (a duplicate, read only when the id column is missing) | `zoho-crm.md` 2.4, marked [M] |
| `Contact Name.id` | | `contact` | `zoho-crm.md` 2.4, marked [M] |
| `Contact Name` | | `contact` (a duplicate, read only when the id column is missing) | `zoho-crm.md` 2.4, marked [M] |
| `Stage` | | `stage` | `zoho-crm.md` 2.4, marked [M] |
| `Type` | | `deal_type` | `zoho-crm.md` 2.4, marked [M] |
| `Probability (%)` | | `probability` | `zoho-crm.md` 2.4, marked [M] |
| `Next Step` | | `next_step` | `zoho-crm.md` 2.4, marked [M] |
| `Expected Revenue` | | none: duplicate | `zoho-crm.md` 2.4, marked [M] |
| `Lead Source` | | `lead_source` | `zoho-crm.md` 2.4, marked [M] |
| `Campaign Source` | | `campaign` | `zoho-crm.md` 2.4, marked [M] |
| `Campaign Source.id` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Pipeline` | | `pipeline` | `zoho-crm.md` 2.4, marked [M] |
| `Reason For Loss` | | `lost_reason` | `zoho-crm.md` 2.4, marked [M] |
| `Overall Sales Duration` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Sales Cycle Duration` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Exchange Rate` | | none: system | memory |

### tasks

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Record Id` | | `sourceId` | `zoho-crm.md` 2.4, marked [M] |
| `Task Owner.id` | | `assignee`, `ownerId` | `zoho-crm.md` 2.4, marked [M] |
| `Task Owner` | | none: duplicate | `zoho-crm.md` 2.4, marked [M] |
| `Created By.id` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Created By` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Modified By.id` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Modified By` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Created Time` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Modified Time` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Last Activity Time` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Tag` | | `tags` | `zoho-crm.md` 2.4, marked [M] |
| `Description` | | `description` | `zoho-crm.md` 2.4, marked [M] |
| `Subject` | | `title` | `zoho-crm.md` 2.4, marked [M] |
| `Due Date` | | `due` | `zoho-crm.md` 2.4, marked [M] |
| `Contact Name.id` | | `contact` | `zoho-crm.md` 2.4, marked [M] |
| `Contact Name` | | `contact` (a duplicate, read only when the id column is missing) | `zoho-crm.md` 2.4, marked [M] |
| `Related To.id` | | `deal`, `company` | `zoho-crm.md` 2.4, marked [M] |
| `Related To` | | `deal`, `company` (a duplicate, read only when the id column is missing) | `zoho-crm.md` 2.4, marked [M] |
| `Status` | | `done`, `status` | `zoho-crm.md` 2.4, marked [M] |
| `Priority` | | `priority` | `zoho-crm.md` 2.4, marked [M] |
| `Closed Time` | | `completed_at` | `zoho-crm.md` 2.4, marked [M] |

### notes

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Record Id` | | `sourceId` | `zoho-crm.md` 2.4, marked [M] |
| `Note Owner.id` | | `author`, `ownerId` | `zoho-crm.md` 2.4, marked [M] |
| `Note Owner` | | none: duplicate | `zoho-crm.md` 2.4, marked [M] |
| `Created By.id` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Created By` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Modified By.id` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Modified By` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Created Time` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Modified Time` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Last Activity Time` | | none: system | `zoho-crm.md` 2.4, marked [M] |
| `Tag` | | `tags` | `zoho-crm.md` 2.4, marked [M] |
| `Note Title` | | `body` | `zoho-crm.md` 2.4, marked [M] |
| `Note Content` | | `body` | `zoho-crm.md` 2.4, marked [M] |
| `Description` | | `body` | `zoho-crm.md` 2.4, marked [M] |
| `Parent ID` | | `company`, `contact`, `deal` | `zoho-crm.md` 2.4, marked [M] |

| Left out | Reason |
| --- | --- |
| `calls` | Calls: they are not taken over as records. |
| `meetings` | Meetings: they are not taken over as records. |
| `quotes` | Quotes: they are not taken over, and a quote of the CRM template numbers itself and is made of lines. |
| `products` | A price list: the CRM template has no record type for products. |
| `vendors` | Suppliers: the CRM template has no record type for them. |
| `campaigns` | Marketing campaigns: the CRM template has no record type for them. |

The headers that recognise the tables left out come from the note (2.4) or, for `Vendor Name` with `Vendor Owner`, from its pattern for every module.

- A link is made by the `.id` column; without it by the name, where the file of the other module has a column with that name. A `Contact Name` alone finds the person only when the file of contacts has a `Full Name` (from memory).
- An export without `Record Id`, without the owner of accounts, leads or tasks, without the account of contacts or without the closing date of deals is not recognised and goes to the rules.
- `Lead Status` fills the lead's own `status`, whose options the inbox works with, so no word becomes a new one. `New`, `Qualified`, `Not a fit`, `Won` and `Lost` are options of the template; `Not Contacted` is `new`, `Junk Lead` and `Not Qualified` are `not_a_fit`, `Lost Lead` is `lost`. Every other word, `Attempted to Contact`, `Contacted`, `Contact in Future` and `Pre-Qualified` among them, gives no value and is reported with its row (`unknown_option`); the store then gives the lead `new`. The word itself is always kept in `old_status`, so a lead that was contacted can still be told from one that was not.
- The address of a lead fills its own `address`, a text of one line and at most 500 signs. A longer one is reported (`too_long`). The plan format cannot join the lines of a `Street` of several lines: the address keeps its line breaks, which that field does not take.
- `Email Opt Out` is read as `true` or `false`, from memory also as `yes`, `no`, `1` and `0`. `Unsubscribed Mode` and `Unsubscribed Time` only say how and when.
- With several currencies in use an annual revenue has its `Currency` beside it too (from memory). The `Exchange Rate` is the old system's own.

Limits:

- mixed-ids: `Related To.id` of a task and `Parent ID` of a note may name records of several modules; each link is tried, and the notices of those that find nothing are false alarms.
- split-parent: when a module that links point at comes in several files, those links are not made and stay open.
- missing-required: a contact without a last name, a lead or account without a name, a deal without a name or stage, a task without a subject and a note without title and content are refused by the store.
- row-filter: an export that holds converted leads brings them in again beside their contact; the field `converted` marks them.
- currency: an export without a `Currency` column takes the currency of the workspace.

## jobber

No real export file was available. The headers are those two other projects wrote down from the client file (the note, 2.3); Jobber itself publishes no list. The headers of its import are further names, since old files get reshaped to them.

The client file is known by `J-ID`, `Is Company?` and `Last Name`. A file in the form of the import has no `J-ID` and is not recognised. The reports of the system (quotes, requests, jobs, visits, invoices, clients) have a client's name, e-mail address and telephone number on every row and are left out; the note has their headers from help pages, not from a file.

### clients

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `J-ID` | | `sourceId` | `jobber.md` 2.3 |
| `Is Company?` | `Is Company` | `is_company` | `jobber.md` 2.3 |
| `Display Name` | `Full name` | none: duplicate | `jobber.md` 2.3; the other names are those of its import |
| `Company Name` | | `company_name` | `jobber.md` 2.3 |
| `Title` | | `salutation` | `jobber.md` 2.3 |
| `First Name` | | `first_name` | `jobber.md` 2.3 |
| `Last Name` | | `last_name` | `jobber.md` 2.3 |
| `E-mails` | `Email` | `email` | `jobber.md` 2.3; the other names are those of its import |
| `Main Phone #s` | `Main Phone` | `phone` | `jobber.md` 2.3; the other names are those of its import |
| `Mobile Phone #s` | `Mobile Phone` | `mobile_phone` | `jobber.md` 2.3; the other names are those of its import |
| `Home Phone #s` | `Home Phone` | `home_phone` | `jobber.md` 2.3; the other names are those of its import |
| `Work Phone #s` | `Work Phone` | `business_phone` | `jobber.md` 2.3; the other names are those of its import |
| `Fax Phone #s` | `Fax` | `fax` | `jobber.md` 2.3; the other names are those of its import |
| `Other Phone #s` | `Other Phone` | `other_phone` | `jobber.md` 2.3; the other names are those of its import |
| `Text Message Enabled Phone #` | `Text Message Enabled Phone Number` | `sms_phone` | `jobber.md` 2.3; the other names are those of its import |
| `Tags` | | `tags` | `jobber.md` 2.3 |
| `Lead Source` | | `lead_source` | `jobber.md` 2.3 |
| `Created Date` | | none: system | `jobber.md` 2.3 |
| `Archived` | | `archived` | `jobber.md` 2.3 |
| `Receives automatic visit reminders?` | | none: system | `jobber.md` 2.3 |
| `Receives automatic job follow-ups?` | | none: system | `jobber.md` 2.3 |
| `Receives automatic quote follow-ups?` | | none: system | `jobber.md` 2.3 |
| `Receives automatic invoice follow-ups?` | | none: system | `jobber.md` 2.3 |
| `Service Property Name` | | `property_name` | `jobber.md` 2.3 |
| `Service Street 1` | `Street` | `address` | `jobber.md` 2.3; the other names are those of its import |
| `Service Street 2` | | `address` | `jobber.md` 2.3 |
| `Service City` | `City` | `address` | `jobber.md` 2.3; the other names are those of its import |
| `Service State` | `Service Province`, `Province/State`, `State`, `Province` | `address` | `jobber.md` 2.3; `Service Province` our reading of it, marked [Own]; the other names without `Service` are those of its import |
| `Service Zip code` | `Service Postal Code`, `Postal Code`, `Zip code` | `address` | `jobber.md` 2.3; `Service Postal Code` our reading of it, marked [Own]; the other names without `Service` are those of its import |
| `Service Country` | `Country` | `address` | `jobber.md` 2.3; the other names are those of its import |
| `Billing Street 1` | | `billing_address` | `jobber.md` 2.3 |
| `Billing Street 2` | | `billing_address` | `jobber.md` 2.3 |
| `Billing City` | | `billing_address` | `jobber.md` 2.3 |
| `Billing State` | `Billing Province` | `billing_address` | `jobber.md` 2.3; `Billing Province` our reading of it, marked [Own] |
| `Billing Zip code` | `Billing Postal Code` | `billing_address` | `jobber.md` 2.3; `Billing Postal Code` our reading of it, marked [Own] |
| `Billing Country` | | `billing_address` | `jobber.md` 2.3 |
| `Account Balance` | | `account_balance` | `jobber.md` 2.3, a header of its import |
| `Note` | | `notes` | `jobber.md` 2.3, a header of its import |

| Left out | Reason |
| --- | --- |
| `quotes` | The quotes report: a quote of the CRM template numbers itself and is made of lines, and its clients are in the client file. |
| `requests` | The requests report: the CRM template has no record type for requests, and its clients are in the client file. |
| `one-off-jobs` | The report of one-off jobs: the CRM template has no record type for jobs, and its clients are in the client file. |
| `recurring-jobs` | The report of recurring jobs: the CRM template has no record type for jobs, and its clients are in the client file. |
| `visits` | The visits report: the CRM template has no record type for visits, and its clients are in the client file. |
| `invoices` | The invoices report: the CRM template has no record type for invoices, and its clients are in the client file. |
| `clients-report` | The clients report: figures of the clients of the client file, who would come in a second time. |

- Every client becomes a contact, a company too: `is_company` marks it, `company_name` has its name. The note says that `Company Name` may hold door codes or other remarks.
- `Title` is a form of address and never the job title.
- The columns of an address are joined with a comma, the service address into `address`, the billing address into `billing_address`.
- A cell with several e-mail addresses or telephone numbers cannot be read as one and is an issue of its row.
- The comma between tags and the words `true`, `false`, `yes` and `no` of the switches come from memory.
- The four switches `Receives automatic …?` steer messages Jobber sends itself. They are shown as open and fill no opt-out: a client who wants no reminder of a visit has not refused e-mail.
- The customer's own fields (`CFT[…]`, `CFS[…]`, `PFT[…]`) are named by nobody and go to the rules.

Limits:

- client-rows: a client with several properties stands on several rows, each with its own `J-ID`, and becomes several contacts.
- missing-required: a client without a last name, such as a company without a named person, is refused by the store.
- currency: `Account Balance` has no currency column; the currency of the workspace is taken.

## google-contacts

No real export file was available. The two tables are the two header sets of Google's own CSV; its Outlook form belongs to `outlook-contacts`. The note found no Swedish header and none was made up (2.7).

The newer set is known by `First Name`, `Last Name`, `File As` and `Labels`, the older one by `Given Name`, `Family Name` and `Group Membership`. No column holds an id.

### contacts-new

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `First Name` | | `first_name` | `google-contacts.md` 2.3 |
| `Middle Name` | | `first_name` | `google-contacts.md` 2.3 |
| `Last Name` | | `last_name` | `google-contacts.md` 2.3 |
| `Phonetic First Name` | | `phonetic_name` | `google-contacts.md` 2.3 |
| `Phonetic Middle Name` | | `phonetic_name` | `google-contacts.md` 2.3 |
| `Phonetic Last Name` | | `phonetic_name` | `google-contacts.md` 2.3 |
| `Name Prefix` | | `salutation` | `google-contacts.md` 2.3 |
| `Name Suffix` | | `name_suffix` | `google-contacts.md` 2.3 |
| `Nickname` | | `nickname` | `google-contacts.md` 2.3 |
| `File As` | | none: duplicate | `google-contacts.md` 2.3 |
| `Organization Name` | `Organisation Name` | `company_name` | `google-contacts.md` 2.3; `Organisation Name` as its import template writes it (2.4) |
| `Organization Title` | `Organisation Title` | `job_title` | `google-contacts.md` 2.3; `Organisation Title` as its import template writes it (2.4) |
| `Organization Department` | `Organisation Department` | `department` | `google-contacts.md` 2.3; `Organisation Department` as its import template writes it (2.4) |
| `Birthday` | | none: private | `google-contacts.md` 2.3 |
| `Notes` | | `notes` | `google-contacts.md` 2.3 |
| `Photo` | | none: system | `google-contacts.md` 2.3 |
| `Labels` | | `labels` | `google-contacts.md` 2.3 |
| `E-mail 1 - Label` | `Email 1 - Label` | `email_labels` | `google-contacts.md` 2.3; `Email 1 - Label` as its import template writes it (2.4) |
| `E-mail 1 - Value` | `Email 1 - Value` | `email` | `google-contacts.md` 2.3; `Email 1 - Value` as its import template writes it (2.4) |
| `E-mail 2 - Label` | `Email 2 - Label` | `email_labels` | `google-contacts.md` 2.3; `Email 2 - Label` as its import template writes it (2.4) |
| `E-mail 2 - Value` | `Email 2 - Value` | `email_2` | `google-contacts.md` 2.3; `Email 2 - Value` as its import template writes it (2.4) |
| `E-mail 3 - Label` | `Email 3 - Label` | `email_labels` | `google-contacts.md` 2.3; `Email 3 - Label` as its import template writes it (2.4) |
| `E-mail 3 - Value` | `Email 3 - Value` | `email_3` | `google-contacts.md` 2.3; `Email 3 - Value` as its import template writes it (2.4) |
| `E-mail 4 - Label` | `Email 4 - Label` | `email_labels` | `google-contacts.md` 2.3, by its numbering; `Email 4 - Label` as its import template writes it (2.4) |
| `E-mail 4 - Value` | `Email 4 - Value` | `more_emails` | `google-contacts.md` 2.3, by its numbering; `Email 4 - Value` as its import template writes it (2.4) |
| `E-mail 5 - Label` | `Email 5 - Label` | `email_labels` | `google-contacts.md` 2.3, by its numbering; `Email 5 - Label` as its import template writes it (2.4) |
| `E-mail 5 - Value` | `Email 5 - Value` | `more_emails` | `google-contacts.md` 2.3, by its numbering; `Email 5 - Value` as its import template writes it (2.4) |
| `Phone 1 - Label` | | `phone_labels` | `google-contacts.md` 2.3 |
| `Phone 1 - Value` | | `phone` | `google-contacts.md` 2.3 |
| `Phone 2 - Label` | | `phone_labels` | `google-contacts.md` 2.3 |
| `Phone 2 - Value` | | `phone_2` | `google-contacts.md` 2.3 |
| `Phone 3 - Label` | | `phone_labels` | `google-contacts.md` 2.3 |
| `Phone 3 - Value` | | `phone_3` | `google-contacts.md` 2.3 |
| `Phone 4 - Label` | | `phone_labels` | `google-contacts.md` 2.3, by its numbering |
| `Phone 4 - Value` | | `more_phones` | `google-contacts.md` 2.3, by its numbering |
| `Phone 5 - Label` | | `phone_labels` | `google-contacts.md` 2.3, by its numbering |
| `Phone 5 - Value` | | `more_phones` | `google-contacts.md` 2.3, by its numbering |
| `Address 1 - Label` | | `address_labels` | `google-contacts.md` 2.3 |
| `Address 1 - Formatted` | | `address` | `google-contacts.md` 2.3 |
| `Address 1 - Street` | | `address` | `google-contacts.md` 2.3 |
| `Address 1 - Extended Address` | | `address` | `google-contacts.md` 2.3 |
| `Address 1 - PO Box` | | `address` | `google-contacts.md` 2.3 |
| `Address 1 - City` | | `address` | `google-contacts.md` 2.3 |
| `Address 1 - Region` | | `address` | `google-contacts.md` 2.3 |
| `Address 1 - Postal Code` | | `address` | `google-contacts.md` 2.3 |
| `Address 1 - Country` | | `address` | `google-contacts.md` 2.3 |
| `Address 2 - Label` | | `address_labels` | `google-contacts.md` 2.3, by its numbering |
| `Address 2 - Formatted` | | `other_address` | `google-contacts.md` 2.3, by its numbering |
| `Address 2 - Street` | | `other_address` | `google-contacts.md` 2.3, by its numbering |
| `Address 2 - Extended Address` | | `other_address` | `google-contacts.md` 2.3, by its numbering |
| `Address 2 - PO Box` | | `other_address` | `google-contacts.md` 2.3, by its numbering |
| `Address 2 - City` | | `other_address` | `google-contacts.md` 2.3, by its numbering |
| `Address 2 - Region` | | `other_address` | `google-contacts.md` 2.3, by its numbering |
| `Address 2 - Postal Code` | | `other_address` | `google-contacts.md` 2.3, by its numbering |
| `Address 2 - Country` | | `other_address` | `google-contacts.md` 2.3, by its numbering |
| `Relation 1 - Label` | | none: private | `google-contacts.md` 2.3 |
| `Relation 1 - Value` | | none: private | `google-contacts.md` 2.3 |
| `Website 1 - Label` | | `website_labels` | `google-contacts.md` 2.3 |
| `Website 1 - Value` | | `website` | `google-contacts.md` 2.3 |
| `Event 1 - Label` | | none: private | `google-contacts.md` 2.3 |
| `Event 1 - Value` | | none: private | `google-contacts.md` 2.3 |
| `Custom Field 1 - Label` | | `custom_fields` | `google-contacts.md` 2.3 |
| `Custom Field 1 - Value` | | `custom_fields` | `google-contacts.md` 2.3 |
| `Relation 2 - Label` | | none: private | `google-contacts.md` 2.3, by its numbering |
| `Relation 2 - Value` | | none: private | `google-contacts.md` 2.3, by its numbering |
| `Website 2 - Label` | | `website_labels` | `google-contacts.md` 2.3, by its numbering |
| `Website 2 - Value` | | `website_2` | `google-contacts.md` 2.3, by its numbering |
| `Event 2 - Label` | | none: private | `google-contacts.md` 2.3, by its numbering |
| `Event 2 - Value` | | none: private | `google-contacts.md` 2.3, by its numbering |
| `Custom Field 2 - Label` | | `custom_fields` | `google-contacts.md` 2.3, by its numbering |
| `Relation 3 - Label` | | none: private | memory |
| `Relation 3 - Value` | | none: private | memory |
| `Relation 4 - Label` | | none: private | memory |
| `Relation 4 - Value` | | none: private | memory |
| `Relation 5 - Label` | | none: private | memory |
| `Relation 5 - Value` | | none: private | memory |
| `Event 3 - Label` | | none: private | memory |
| `Event 3 - Value` | | none: private | memory |
| `Event 4 - Label` | | none: private | memory |
| `Event 4 - Value` | | none: private | memory |
| `Event 5 - Label` | | none: private | memory |
| `Event 5 - Value` | | none: private | memory |
| `Custom Field 2 - Value` | | `custom_fields` | `google-contacts.md` 2.3, by its numbering |

### contacts-old

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Name` | | none: duplicate | `google-contacts.md` 2.4 |
| `Given Name` | | `first_name` | `google-contacts.md` 2.4 |
| `Additional Name` | | `first_name` | `google-contacts.md` 2.4 |
| `Family Name` | | `last_name` | `google-contacts.md` 2.4 |
| `Yomi Name` | | none: duplicate | `google-contacts.md` 2.4 |
| `Given Name Yomi` | | `phonetic_name` | `google-contacts.md` 2.4 |
| `Additional Name Yomi` | | `phonetic_name` | `google-contacts.md` 2.4 |
| `Family Name Yomi` | | `phonetic_name` | `google-contacts.md` 2.4 |
| `Name Prefix` | | `salutation` | `google-contacts.md` 2.4 |
| `Name Suffix` | | `name_suffix` | `google-contacts.md` 2.4 |
| `Initials` | | none: duplicate | `google-contacts.md` 2.4 |
| `Nickname` | | `nickname` | `google-contacts.md` 2.4 |
| `Short Name` | | none: duplicate | `google-contacts.md` 2.4 |
| `Maiden Name` | | none: private | `google-contacts.md` 2.4 |
| `Birthday` | | none: private | `google-contacts.md` 2.4 |
| `Gender` | | none: private | `google-contacts.md` 2.4 |
| `Hobby` | | none: private | `google-contacts.md` 2.4 |
| `Location` | | `location` | `google-contacts.md` 2.4 |
| `Billing Information` | | `billing_information` | `google-contacts.md` 2.4 |
| `Directory Server` | | none: system | `google-contacts.md` 2.4 |
| `Mileage` | | `mileage` | `google-contacts.md` 2.4 |
| `Occupation` | | `profession` | `google-contacts.md` 2.4 |
| `Sensitivity` | | `sensitivity` | `google-contacts.md` 2.4 |
| `Priority` | | `priority` | `google-contacts.md` 2.4 |
| `Subject` | | `subject` | `google-contacts.md` 2.4 |
| `Notes` | | `notes` | `google-contacts.md` 2.4 |
| `Language` | | `language` | `google-contacts.md` 2.4, marked [M] |
| `Photo` | | none: system | `google-contacts.md` 2.4, marked [M] |
| `Group Membership` | | `labels` | `google-contacts.md` 2.4 |
| `IM 1 - Type` | | `chat` | `google-contacts.md` 2.4, marked [M] |
| `IM 1 - Service` | | `chat` | `google-contacts.md` 2.4, marked [M] |
| `IM 1 - Value` | | `chat` | `google-contacts.md` 2.4, marked [M] |
| `Organization 1 - Type` | | none: system | `google-contacts.md` 2.4 |
| `Organization 1 - Name` | | `company_name` | `google-contacts.md` 2.4 |
| `Organization 1 - Yomi Name` | | none: duplicate | `google-contacts.md` 2.4 |
| `Organization 1 - Title` | | `job_title` | `google-contacts.md` 2.4 |
| `Organization 1 - Department` | | `department` | `google-contacts.md` 2.4 |
| `Organization 1 - Symbol` | | `ticker_symbol` | `google-contacts.md` 2.4 |
| `Organization 1 - Location` | | `office_location` | `google-contacts.md` 2.4 |
| `Organization 1 - Job Description` | | `job_description` | `google-contacts.md` 2.4 |
| `E-mail 1 - Type` | `Email 1 - Type` | `email_labels` | `google-contacts.md` 2.4; `Email 1 - Type` after the spelling of its import template (2.4) |
| `E-mail 1 - Value` | `Email 1 - Value` | `email` | `google-contacts.md` 2.4; `Email 1 - Value` as its import template writes it (2.4) |
| `E-mail 2 - Type` | `Email 2 - Type` | `email_labels` | `google-contacts.md` 2.4; `Email 2 - Type` after the spelling of its import template (2.4) |
| `E-mail 2 - Value` | `Email 2 - Value` | `email_2` | `google-contacts.md` 2.4; `Email 2 - Value` as its import template writes it (2.4) |
| `E-mail 3 - Type` | `Email 3 - Type` | `email_labels` | `google-contacts.md` 2.4; `Email 3 - Type` after the spelling of its import template (2.4) |
| `E-mail 3 - Value` | `Email 3 - Value` | `email_3` | `google-contacts.md` 2.4; `Email 3 - Value` as its import template writes it (2.4) |
| `E-mail 4 - Type` | `Email 4 - Type` | `email_labels` | `google-contacts.md` 2.4, by its numbering; `Email 4 - Type` after the spelling of its import template (2.4) |
| `E-mail 4 - Value` | `Email 4 - Value` | `more_emails` | `google-contacts.md` 2.4, by its numbering; `Email 4 - Value` as its import template writes it (2.4) |
| `E-mail 5 - Type` | `Email 5 - Type` | `email_labels` | `google-contacts.md` 2.4, by its numbering; `Email 5 - Type` after the spelling of its import template (2.4) |
| `E-mail 5 - Value` | `Email 5 - Value` | `more_emails` | `google-contacts.md` 2.4, by its numbering; `Email 5 - Value` as its import template writes it (2.4) |
| `Phone 1 - Type` | | `phone_labels` | `google-contacts.md` 2.4 |
| `Phone 1 - Value` | | `phone` | `google-contacts.md` 2.4 |
| `Phone 2 - Type` | | `phone_labels` | `google-contacts.md` 2.4 |
| `Phone 2 - Value` | | `phone_2` | `google-contacts.md` 2.4 |
| `Phone 3 - Type` | | `phone_labels` | `google-contacts.md` 2.4 |
| `Phone 3 - Value` | | `phone_3` | `google-contacts.md` 2.4 |
| `Phone 4 - Type` | | `phone_labels` | `google-contacts.md` 2.4, by its numbering |
| `Phone 4 - Value` | | `more_phones` | `google-contacts.md` 2.4, by its numbering |
| `Phone 5 - Type` | | `phone_labels` | `google-contacts.md` 2.4, by its numbering |
| `Phone 5 - Value` | | `more_phones` | `google-contacts.md` 2.4, by its numbering |
| `Address 1 - Type` | | `address_labels` | `google-contacts.md` 2.4 |
| `Address 1 - Formatted` | | `address` | `google-contacts.md` 2.4 |
| `Address 1 - Street` | | `address` | `google-contacts.md` 2.4 |
| `Address 1 - Extended Address` | | `address` | `google-contacts.md` 2.4 |
| `Address 1 - PO Box` | | `address` | `google-contacts.md` 2.4 |
| `Address 1 - City` | | `address` | `google-contacts.md` 2.4 |
| `Address 1 - Region` | | `address` | `google-contacts.md` 2.4 |
| `Address 1 - Postal Code` | | `address` | `google-contacts.md` 2.4 |
| `Address 1 - Country` | | `address` | `google-contacts.md` 2.4 |
| `Address 2 - Type` | | `address_labels` | `google-contacts.md` 2.4, by its numbering |
| `Address 2 - Formatted` | | `other_address` | `google-contacts.md` 2.4, by its numbering |
| `Address 2 - Street` | | `other_address` | `google-contacts.md` 2.4, by its numbering |
| `Address 2 - Extended Address` | | `other_address` | `google-contacts.md` 2.4, by its numbering |
| `Address 2 - PO Box` | | `other_address` | `google-contacts.md` 2.4, by its numbering |
| `Address 2 - City` | | `other_address` | `google-contacts.md` 2.4, by its numbering |
| `Address 2 - Region` | | `other_address` | `google-contacts.md` 2.4, by its numbering |
| `Address 2 - Postal Code` | | `other_address` | `google-contacts.md` 2.4, by its numbering |
| `Address 2 - Country` | | `other_address` | `google-contacts.md` 2.4, by its numbering |
| `Relation 1 - Type` | | none: private | `google-contacts.md` 2.4 |
| `Relation 1 - Value` | | none: private | `google-contacts.md` 2.4 |
| `Website 1 - Type` | | `website_labels` | `google-contacts.md` 2.4 |
| `Website 1 - Value` | | `website` | `google-contacts.md` 2.4 |
| `Event 1 - Type` | | none: private | `google-contacts.md` 2.4, marked [M] |
| `Event 1 - Value` | | none: private | `google-contacts.md` 2.4, marked [M] |
| `Custom Field 1 - Type` | | `custom_fields` | `google-contacts.md` 2.4 |
| `Custom Field 1 - Value` | | `custom_fields` | `google-contacts.md` 2.4 |
| `Relation 2 - Type` | | none: private | `google-contacts.md` 2.4, by its numbering |
| `Relation 2 - Value` | | none: private | `google-contacts.md` 2.4, by its numbering |
| `Website 2 - Type` | | `website_labels` | `google-contacts.md` 2.4, by its numbering |
| `Website 2 - Value` | | `website_2` | `google-contacts.md` 2.4, by its numbering |
| `Event 2 - Type` | | none: private | `google-contacts.md` 2.4, by its numbering, marked [M] |
| `Event 2 - Value` | | none: private | `google-contacts.md` 2.4, by its numbering, marked [M] |
| `Custom Field 2 - Type` | | `custom_fields` | `google-contacts.md` 2.4, by its numbering |
| `Relation 3 - Type` | | none: private | memory |
| `Relation 3 - Value` | | none: private | memory |
| `Relation 4 - Type` | | none: private | memory |
| `Relation 4 - Value` | | none: private | memory |
| `Relation 5 - Type` | | none: private | memory |
| `Relation 5 - Value` | | none: private | memory |
| `Event 3 - Type` | | none: private | memory |
| `Event 3 - Value` | | none: private | memory |
| `Event 4 - Type` | | none: private | memory |
| `Event 4 - Value` | | none: private | memory |
| `Event 5 - Type` | | none: private | memory |
| `Event 5 - Value` | | none: private | memory |
| `Custom Field 2 - Value` | | `custom_fields` | `google-contacts.md` 2.4, by its numbering |

- The numbered groups are named as far as the note's list goes: five e-mails and telephones, two of each other group, one chat address and one organisation. Relations and events are named to five, from memory, because they are private. A higher number goes to the rules.
- An address comes from `Formatted`; in a file without that column, or with nothing in it, it is joined from its parts. The choice is made for the file, not for each row.
- `Labels` and `Group Membership` stay text: as tags the system group `* myContacts` would become an option on everybody.
- Labels of several e-mails, telephones, addresses or websites are joined in the order of their numbers; an empty one leaves no gap.
- A cell with several values, divided by ` ::: `, is an issue of its row where one address or number is expected.
- Birthdays, relations, events, the maiden name, the gender and the hobby are private and are not imported.

Limits:

- missing-required: a contact without a last name (one word as a name, or a company only) is refused by the store.

## outlook-contacts

No real export file was available. The classic form has 92 columns, in English or with the Swedish names of an old version (the note, 2.2); the web form has 61. Google's Outlook form is the classic one with a few other names and is recognised here.

Both are known by `First Name`, `Last Name` and `E-mail Address`, the classic form also by `User 1`, the web form by `Given Yomi`. A classic file whose owner dropped one of these columns in the export dialog is not recognised.

### contacts-classic

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Title` | `Titel` | `salutation` | `outlook-contacts.md` 2.2 |
| `First Name` | `Förnamn` | `first_name` | `outlook-contacts.md` 2.2 |
| `Middle Name` | `Mellannamn` | `first_name` | `outlook-contacts.md` 2.2 |
| `Last Name` | `Efternamn` | `last_name` | `outlook-contacts.md` 2.2 |
| `Suffix` | `Namnsuffix` | `name_suffix` | `outlook-contacts.md` 2.2; `Suffix` in Swedish marked [M] |
| `Company` | `Företag` | `company_name` | `outlook-contacts.md` 2.2 |
| `Department` | `Avdelning` | `department` | `outlook-contacts.md` 2.2 |
| `Job Title` | `Befattning` | `job_title` | `outlook-contacts.md` 2.2 |
| `Business Street` | `Gatuadress, arbete` | `address` | `outlook-contacts.md` 2.2 |
| `Business Street 2` | `Gatuadress 2, arbete` | `address` | `outlook-contacts.md` 2.2 |
| `Business Street 3` | `Gatuadress 3, arbete` | `address` | `outlook-contacts.md` 2.2 |
| `Business City` | `Ort, arbete` | `address` | `outlook-contacts.md` 2.2 |
| `Business State` | `Region, arbete` | `address` | `outlook-contacts.md` 2.2 |
| `Business Postal Code` | `Postadress, arbete` | `address` | `outlook-contacts.md` 2.2 |
| `Business Country/Region` | `Business Country`, `Land, arbete` | `address` | `outlook-contacts.md` 2.2 |
| `Home Street` | `Gatuadress, hem` | `home_address` | `outlook-contacts.md` 2.2 |
| `Home Street 2` | `Gatuadress 2, hem` | `home_address` | `outlook-contacts.md` 2.2 |
| `Home Street 3` | `Gatuadress 3, hem` | `home_address` | `outlook-contacts.md` 2.2 |
| `Home City` | `Hemort` | `home_address` | `outlook-contacts.md` 2.2 |
| `Home State` | `Region, hem` | `home_address` | `outlook-contacts.md` 2.2 |
| `Home Postal Code` | `Postnr, hem` | `home_address` | `outlook-contacts.md` 2.2 |
| `Home Country/Region` | `Home Country`, `Land, hem` | `home_address` | `outlook-contacts.md` 2.2 |
| `Other Street` | `Annan gata` | `other_address` | `outlook-contacts.md` 2.2 |
| `Other Street 2` | `Annan gata 2` | `other_address` | `outlook-contacts.md` 2.2 |
| `Other Street 3` | `Annan gata 3` | `other_address` | `outlook-contacts.md` 2.2 |
| `Other City` | `Annan ort` | `other_address` | `outlook-contacts.md` 2.2 |
| `Other State` | `Annan region` | `other_address` | `outlook-contacts.md` 2.2 |
| `Other Postal Code` | `Annat postnummer` | `other_address` | `outlook-contacts.md` 2.2 |
| `Other Country/Region` | `Other Country`, `Annat land` | `other_address` | `outlook-contacts.md` 2.2 |
| `Assistant's Phone` | `Telefon, assistent` | `assistant_phone` | `outlook-contacts.md` 2.2 |
| `Business Fax` | `Fax arbete` | `fax` | `outlook-contacts.md` 2.2 |
| `Business Phone` | `Arbete`, `Telefon (arbete)` | `business_phone` | `outlook-contacts.md` 2.2 |
| `Business Phone 2` | `Telefon 2, arbete` | `phone_2` | `outlook-contacts.md` 2.2 |
| `Callback` | `Motringning` | `more_phones` | `outlook-contacts.md` 2.2 |
| `Car Phone` | `Biltelefon` | `more_phones` | `outlook-contacts.md` 2.2 |
| `Company Main Phone` | `Företag, växel` | `company_phone` | `outlook-contacts.md` 2.2 |
| `Home Fax` | `Fax, hem` | `more_phones` | `outlook-contacts.md` 2.2 |
| `Home Phone` | `Hem` | `home_phone` | `outlook-contacts.md` 2.2 |
| `Home Phone 2` | `Telefon 2, hem` | `phone_3` | `outlook-contacts.md` 2.2 |
| `ISDN` | | `more_phones` | `outlook-contacts.md` 2.2 |
| `Mobile Phone` | `Mobiltelefon` | `phone` | `outlook-contacts.md` 2.2 |
| `Other Fax` | `Fax, annan` | `more_phones` | `outlook-contacts.md` 2.2 |
| `Other Phone` | `Telefon, annan` | `other_phone` | `outlook-contacts.md` 2.2 |
| `Pager` | `Personsökare` | `more_phones` | `outlook-contacts.md` 2.2 |
| `Primary Phone` | `Telefon 1` | `more_phones` | `outlook-contacts.md` 2.2 |
| `Radio Phone` | `Telefon 2` | `more_phones` | `outlook-contacts.md` 2.2 |
| `TTY/TDD Phone` | `TTY/TDD-telefon` | `more_phones` | `outlook-contacts.md` 2.2 |
| `Telex` | | `more_phones` | `outlook-contacts.md` 2.2 |
| `Account` | `Konto` | `account` | `outlook-contacts.md` 2.2 |
| `Anniversary` | `Årsdag` | none: private | `outlook-contacts.md` 2.2 |
| `Assistant's Name` | `Namn, assistent` | `assistant` | `outlook-contacts.md` 2.2 |
| `Billing Information` | `Fakturering` | `billing_information` | `outlook-contacts.md` 2.2 |
| `Birthday` | `Födelsedag` | none: private | `outlook-contacts.md` 2.2 |
| `Business Address PO Box` | `Arbetsadress, box` | `address` | `outlook-contacts.md` 2.2 |
| `Categories` | `Kategorier` | `tags` | `outlook-contacts.md` 2.2 |
| `Children` | `Barn` | none: private | `outlook-contacts.md` 2.2 |
| `Directory Server` | `Katalogserver` | none: system | `outlook-contacts.md` 2.2 |
| `E-mail Address` | `E-postadress` | `email` | `outlook-contacts.md` 2.2 |
| `E-mail Type` | `E-posttyp` | none: system | `outlook-contacts.md` 2.2 |
| `E-mail Display Name` | `E-postnamn` | none: duplicate | `outlook-contacts.md` 2.2 |
| `E-mail 2 Address` | `E-postadress 2` | `email_2` | `outlook-contacts.md` 2.2 |
| `E-mail 2 Type` | `E-posttyp 2` | none: system | `outlook-contacts.md` 2.2 |
| `E-mail 2 Display Name` | `E-postnamn 2` | none: duplicate | `outlook-contacts.md` 2.2 |
| `E-mail 3 Address` | `E-postadress 3` | `email_3` | `outlook-contacts.md` 2.2 |
| `E-mail 3 Type` | `E-posttyp 3` | none: system | `outlook-contacts.md` 2.2 |
| `E-mail 3 Display Name` | `E-postnamn 3` | none: duplicate | `outlook-contacts.md` 2.2 |
| `Gender` | `Kön` | none: private | `outlook-contacts.md` 2.2 |
| `Government ID Number` | `Personnummer` | none: private | `outlook-contacts.md` 2.2 |
| `Hobby` | | none: private | `outlook-contacts.md` 2.2 |
| `Home Address PO Box` | `Hemadress, box` | `home_address` | `outlook-contacts.md` 2.2 |
| `Initials` | `Initialer` | none: duplicate | `outlook-contacts.md` 2.2 |
| `Internet Free Busy` | `Ledig/upptagen-information för Internet` | none: system | `outlook-contacts.md` 2.2 |
| `Keywords` | `Nyckelord` | `keywords` | `outlook-contacts.md` 2.2 |
| `Language` | `Språk` | `language` | `outlook-contacts.md` 2.2 |
| `Location` | `Plats` | `location` | `outlook-contacts.md` 2.2 |
| `Manager's Name` | `Namn, chef` | `manager` | `outlook-contacts.md` 2.2 |
| `Mileage` | `Reseersättning (km)` | `mileage` | `outlook-contacts.md` 2.2 |
| `Notes` | `Anteckningar` | `notes` | `outlook-contacts.md` 2.2 |
| `Office Location` | `Arbetsplats` | `office_location` | `outlook-contacts.md` 2.2 |
| `Organizational ID Number` | `Organisationsnummer` | `organisation_number` | `outlook-contacts.md` 2.2 |
| `Other Address PO Box` | `Annan adress, box` | `other_address` | `outlook-contacts.md` 2.2 |
| `Priority` | `Prioritet` | `priority` | `outlook-contacts.md` 2.2 |
| `Private` | `Privat` | `private` | `outlook-contacts.md` 2.2 |
| `Profession` | `Yrke` | `profession` | `outlook-contacts.md` 2.2 |
| `Referred By` | `Referens` | `referred_by` | `outlook-contacts.md` 2.2 |
| `Sensitivity` | `Känslighet` | `sensitivity` | `outlook-contacts.md` 2.2 |
| `Spouse` | `Make maka` | none: private | `outlook-contacts.md` 2.2 |
| `User 1` | `Användare 1` | `user_1` | `outlook-contacts.md` 2.2 |
| `User 2` | `Användare 2` | `user_2` | `outlook-contacts.md` 2.2 |
| `User 3` | `Användare 3` | `user_3` | `outlook-contacts.md` 2.2 |
| `User 4` | `Användare 4` | `user_4` | `outlook-contacts.md` 2.2 |
| `Web Page` | `Webbsida` | `website` | `outlook-contacts.md` 2.2 |
| `Business Address` | | `address` | `google-contacts.md` 2.5, marked [M] |
| `Home Address` | | `home_address` | `google-contacts.md` 2.5, marked [M] |
| `Other Address` | | `other_address` | `google-contacts.md` 2.5, marked [M] |

### contacts-web

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `First Name` | `Förnamn` | `first_name` | `outlook-contacts.md` 2.3 |
| `Middle Name` | `Mellannamn` | `first_name` | `outlook-contacts.md` 2.3 |
| `Last Name` | `Efternamn` | `last_name` | `outlook-contacts.md` 2.3 |
| `Title` | `Titel` | `salutation` | `outlook-contacts.md` 2.3 |
| `Suffix` | | `name_suffix` | `outlook-contacts.md` 2.3 |
| `Nickname` | | `nickname` | `outlook-contacts.md` 2.3 |
| `Given Yomi` | | `phonetic_name` | `outlook-contacts.md` 2.3 |
| `Surname Yomi` | | `phonetic_name` | `outlook-contacts.md` 2.3 |
| `E-mail Address` | | `email` | `outlook-contacts.md` 2.3 |
| `E-mail 2 Address` | | `email_2` | `outlook-contacts.md` 2.3 |
| `E-mail 3 Address` | | `email_3` | `outlook-contacts.md` 2.3 |
| `Home Phone` | | `home_phone` | `outlook-contacts.md` 2.3 |
| `Home Phone 2` | | `phone_3` | `outlook-contacts.md` 2.3 |
| `Business Phone` | | `business_phone` | `outlook-contacts.md` 2.3 |
| `Business Phone 2` | | `phone_2` | `outlook-contacts.md` 2.3 |
| `Mobile Phone` | | `phone` | `outlook-contacts.md` 2.3 |
| `Car Phone` | | `more_phones` | `outlook-contacts.md` 2.3 |
| `Other Phone` | | `other_phone` | `outlook-contacts.md` 2.3 |
| `Primary Phone` | | `more_phones` | `outlook-contacts.md` 2.3 |
| `Pager` | | `more_phones` | `outlook-contacts.md` 2.3 |
| `Business Fax` | | `fax` | `outlook-contacts.md` 2.3 |
| `Home Fax` | | `more_phones` | `outlook-contacts.md` 2.3 |
| `Other Fax` | | `more_phones` | `outlook-contacts.md` 2.3 |
| `Company Main Phone` | | `company_phone` | `outlook-contacts.md` 2.3 |
| `Callback` | | `more_phones` | `outlook-contacts.md` 2.3 |
| `Radio Phone` | | `more_phones` | `outlook-contacts.md` 2.3 |
| `Telex` | | `more_phones` | `outlook-contacts.md` 2.3 |
| `TTY/TDD Phone` | | `more_phones` | `outlook-contacts.md` 2.3 |
| `IMAddress` | | `chat` | `outlook-contacts.md` 2.3 |
| `Job Title` | | `job_title` | `outlook-contacts.md` 2.3 |
| `Department` | | `department` | `outlook-contacts.md` 2.3 |
| `Company` | | `company_name` | `outlook-contacts.md` 2.3 |
| `Office Location` | | `office_location` | `outlook-contacts.md` 2.3 |
| `Manager's Name` | | `manager` | `outlook-contacts.md` 2.3 |
| `Assistant's Name` | | `assistant` | `outlook-contacts.md` 2.3 |
| `Assistant's Phone` | | `assistant_phone` | `outlook-contacts.md` 2.3 |
| `Company Yomi` | | none: duplicate | `outlook-contacts.md` 2.3 |
| `Business Street` | | `address` | `outlook-contacts.md` 2.3 |
| `Business City` | | `address` | `outlook-contacts.md` 2.3 |
| `Business State` | | `address` | `outlook-contacts.md` 2.3 |
| `Business Postal Code` | | `address` | `outlook-contacts.md` 2.3 |
| `Business Country/Region` | `Business Country` | `address` | `outlook-contacts.md` 2.3; `Business Country` 2.2 |
| `Home Street` | | `home_address` | `outlook-contacts.md` 2.3 |
| `Home City` | | `home_address` | `outlook-contacts.md` 2.3 |
| `Home State` | | `home_address` | `outlook-contacts.md` 2.3 |
| `Home Postal Code` | | `home_address` | `outlook-contacts.md` 2.3 |
| `Home Country/Region` | `Home Country` | `home_address` | `outlook-contacts.md` 2.3; `Home Country` 2.2 |
| `Other Street` | | `other_address` | `outlook-contacts.md` 2.3 |
| `Other City` | | `other_address` | `outlook-contacts.md` 2.3 |
| `Other State` | | `other_address` | `outlook-contacts.md` 2.3 |
| `Other Postal Code` | | `other_address` | `outlook-contacts.md` 2.3 |
| `Other Country/Region` | `Other Country` | `other_address` | `outlook-contacts.md` 2.3; `Other Country` 2.2 |
| `Personal Web Page` | | `website_2` | `outlook-contacts.md` 2.3 |
| `Spouse` | | none: private | `outlook-contacts.md` 2.3 |
| `Schools` | | none: private | `outlook-contacts.md` 2.3 |
| `Hobby` | | none: private | `outlook-contacts.md` 2.3 |
| `Location` | | `location` | `outlook-contacts.md` 2.3 |
| `Web Page` | | `website` | `outlook-contacts.md` 2.3 |
| `Birthday` | | none: private | `outlook-contacts.md` 2.3 |
| `Anniversary` | | none: private | `outlook-contacts.md` 2.3 |
| `Notes` | | `notes` | `outlook-contacts.md` 2.3 |

- `Title` is a form of address and never the job title, which is `Job Title`.
- The mobile number is the main one; a row without it has no `phone`, only the fields of its other numbers.
- A box number is joined between the street and the city. The whole address of Google's form is read only when the file has none of its parts, or nothing in them.
- `Categories` are divided at `;`. The note expects a comma on a computer with American settings: there several categories become one tag.
- A path inside Exchange (`/o=…`) is no e-mail address and an issue of its row.
- The words `Sant`, `Falskt`, `Ja` and `Nej` of a Swedish `Private` come from memory, `Yes` and `No` too.
- Birthday, anniversary, children, spouse, gender, government id, hobby and schools are private and are not imported.

Limits:

- missing-required: a contact without a last name (one word as a name, or a company only) is refused by the store.
- row-filter: a contact marked `Private` is imported like the others and only marked by `private`. The web form does not say which contacts are private.

## vcard

No real export file was available. A `.vcf` file has no header row: the columns of the table `cards` are fixed by the reader of this product (design 14.2), in English for every phone and program, so there are no other names and no Swedish ones. vCard 2.1, 3.0 and 4.0 give the same table. The notes on the vendors are `apple-icloud-contacts.md` 5, `google-contacts.md` 2.8 and `outlook-contacts.md` 2.5.

The table is known by `full_name`, `email_1`, `phone_1_type` and `uid`; all its columns are always there.

### cards

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `full_name` | | none: duplicate | `part-40.md` 14.2 |
| `first_name` | | `first_name` | `part-40.md` 14.2 |
| `last_name` | | `last_name` | `part-40.md` 14.2 |
| `organisation` | | `company_name` | `part-40.md` 14.2 |
| `title` | | `job_title` | `part-40.md` 14.2 |
| `email_1` | | `email` | `part-40.md` 14.2 |
| `email_2` | | `email_2` | `part-40.md` 14.2 |
| `email_3` | | `email_3` | `part-40.md` 14.2 |
| `phone_1` | | `phone` | `part-40.md` 14.2 |
| `phone_2` | | `phone_2` | `part-40.md` 14.2 |
| `phone_3` | | `phone_3` | `part-40.md` 14.2 |
| `phone_1_type` | | `phone_labels` | `part-40.md` 14.2 |
| `phone_2_type` | | `phone_labels` | `part-40.md` 14.2 |
| `phone_3_type` | | `phone_labels` | `part-40.md` 14.2 |
| `street` | | `address` | `part-40.md` 14.2 |
| `city` | | `address` | `part-40.md` 14.2 |
| `region` | | `address` | `part-40.md` 14.2 |
| `postal_code` | | `address` | `part-40.md` 14.2 |
| `country` | | `address` | `part-40.md` 14.2 |
| `url` | | `website` | `part-40.md` 14.2 |
| `birthday` | | none: private | `part-40.md` 14.2 |
| `note` | | `notes` | `part-40.md` 14.2 |
| `uid` | | none: system | `part-40.md` 14.2 |

- `full_name` says what `first_name` and `last_name` say.
- `uid` is not the id of a row: Google writes none and the two real Apple files of the note have none (`google-contacts.md` 2.8, `apple-icloud-contacts.md` 2), so a file may hold cards with and without one.
- Every card with a person or a company becomes a contact; a card of a company alone has no last name. No company record is made.
- The reader joins the parts of `ORG` in the one column `organisation`, so a card with a department gives `company_name` as `Company, Department`.
- The oldest Apple files write a web address as `http\://…`. The reader keeps the backslash, so such an address is refused (`invalid_url`) and the contact comes without a website.
- The reader has no column for categories, e-mail or address labels, photos or groups, so none of these is imported. A fourth e-mail or telephone, a further address and a middle name are not imported either.
- A birthday is private and is not imported.

Limits:

- missing-required: a contact without a last name (one word as a name, or a company only) is refused by the store.

## pipedrive-connected

No live account was available. The columns are the keys of the standard fields as the source writes them; a custom field has its label and goes to the rules.

### organizations

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `id` | | `sourceId` | `sources/pipedrive.ts` |
| `name` | | `name` | `sources/pipedrive.ts` |
| `owner_id` | | `owner`, `ownerId` | `sources/pipedrive.ts` |
| `address` | | `address` | `sources/pipedrive.ts` |
| `address_country` | | none: duplicate | `sources/pipedrive.ts` |
| `address_admin_area_level_1` | | none: duplicate | `sources/pipedrive.ts` |
| `address_admin_area_level_2` | | none: duplicate | `sources/pipedrive.ts` |
| `address_locality` | | none: duplicate | `sources/pipedrive.ts` |
| `address_sublocality` | | none: duplicate | `sources/pipedrive.ts` |
| `address_route` | | none: duplicate | `sources/pipedrive.ts` |
| `address_street_number` | | none: duplicate | `sources/pipedrive.ts` |
| `address_subpremise` | | none: duplicate | `sources/pipedrive.ts` |
| `address_postal_code` | | none: duplicate | `sources/pipedrive.ts` |
| `website` | | `website` | `sources/pipedrive.ts` |
| `annual_revenue` | | `annual_revenue` | `sources/pipedrive.ts` |
| `employee_count` | | `employees` | `sources/pipedrive.ts` |
| `label_ids` | | `tags` | `sources/pipedrive.ts` |
| `add_time` | | none: system | `sources/pipedrive.ts` |
| `update_time` | | none: system | `sources/pipedrive.ts` |

### persons

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `id` | | `sourceId` | `sources/pipedrive.ts` |
| `name` | | none: duplicate | `sources/pipedrive.ts` |
| `first_name` | | `first_name` | `sources/pipedrive.ts` |
| `last_name` | | `last_name` | `sources/pipedrive.ts` |
| `org_id` | | `company` | `sources/pipedrive.ts` |
| `owner_id` | | `owner`, `ownerId` | `sources/pipedrive.ts` |
| `emails` | | `email` | `sources/pipedrive.ts` |
| `emails_all` | | `more_emails` | `sources/pipedrive.ts` |
| `phones` | | `phone` | `sources/pipedrive.ts` |
| `phones_all` | | `more_phones` | `sources/pipedrive.ts` |
| `label_ids` | | `tags` | `sources/pipedrive.ts` |
| `add_time` | | none: system | `sources/pipedrive.ts` |
| `update_time` | | none: system | `sources/pipedrive.ts` |

### deals

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `id` | | `sourceId` | `sources/pipedrive.ts` |
| `title` | | `name` | `sources/pipedrive.ts` |
| `value` | | `amount` | `sources/pipedrive.ts` |
| `value_currency` | | `currency` | `sources/pipedrive.ts` |
| `currency` | | none: duplicate | `sources/pipedrive.ts` |
| `status` | | `stage` | `sources/pipedrive.ts` |
| `pipeline_id` | | `pipeline` | `sources/pipedrive.ts` |
| `stage_id` | | `stage` | `sources/pipedrive.ts` |
| `person_id` | | `contact` | `sources/pipedrive.ts` |
| `org_id` | | `company` | `sources/pipedrive.ts` |
| `owner_id` | | `owner`, `ownerId` | `sources/pipedrive.ts` |
| `expected_close_date` | | `expected_close` | `sources/pipedrive.ts` |
| `won_time` | | `won_at` | `sources/pipedrive.ts` |
| `lost_time` | | `lost_at` | `sources/pipedrive.ts` |
| `lost_reason` | | `lost_reason` | `sources/pipedrive.ts` |
| `label_ids` | | `tags` | `sources/pipedrive.ts` |
| `add_time` | | none: system | `sources/pipedrive.ts` |
| `update_time` | | none: system | `sources/pipedrive.ts` |
| `is_archived` | | none: no place | `sources/pipedrive.ts` |

### leads

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `id` | | `sourceId` | `sources/pipedrive.ts` |
| `title` | | `name` | `sources/pipedrive.ts` |
| `value` | | `amount` | `sources/pipedrive.ts` |
| `value_currency` | | `currency` | `sources/pipedrive.ts` |
| `person_id` | | `contact` | `sources/pipedrive.ts` |
| `organization_id` | | `company` | `sources/pipedrive.ts` |
| `owner_id` | | `owner`, `ownerId` | `sources/pipedrive.ts` |
| `expected_close_date` | | `expected_close` | `sources/pipedrive.ts` |
| `source_name` | | `lead_source` | `sources/pipedrive.ts` |
| `add_time` | | none: system | `sources/pipedrive.ts` |
| `update_time` | | none: system | `sources/pipedrive.ts` |
| `label_ids` | | `tags` | `sources/pipedrive.ts` |
| `is_archived` | | none: no place | `sources/pipedrive.ts` |

### activities

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `id` | | `sourceId` | `sources/pipedrive.ts` |
| `subject` | | `title` | `sources/pipedrive.ts` |
| `type` | | `activity_type` | `sources/pipedrive.ts` |
| `due_date` | | `due` | `sources/pipedrive.ts` |
| `due_time` | | none: no place | `sources/pipedrive.ts` |
| `done` | | `done` | `sources/pipedrive.ts` |
| `deal_id` | | `deal` | `sources/pipedrive.ts` |
| `person_id` | | `contact` | `sources/pipedrive.ts` |
| `org_id` | | `company` | `sources/pipedrive.ts` |
| `note` | | `description` | `sources/pipedrive.ts` |
| `add_time` | | none: system | `sources/pipedrive.ts` |
| `update_time` | | none: system | `sources/pipedrive.ts` |
| `lead_id` | | none: open | `sources/pipedrive.ts` |
| `owner_id` | | `assignee`, `ownerId` | `sources/pipedrive.ts` |
| `priority` | | `priority` | `sources/pipedrive.ts` |

### notes

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `id` | | `sourceId` | `sources/pipedrive.ts` |
| `content` | | `body` | `sources/pipedrive.ts` |
| `user_id` | | `author`, `ownerId` | `sources/pipedrive.ts` |
| `person_id` | | `contact` | `sources/pipedrive.ts` |
| `org_id` | | `company` | `sources/pipedrive.ts` |
| `add_time` | | none: system | `sources/pipedrive.ts` |
| `update_time` | | none: system | `sources/pipedrive.ts` |
| `deal_id` | | `deal` | `sources/pipedrive.ts` |
| `lead_id` | | none: open | `sources/pipedrive.ts` |

| Left out | Reason |
| --- | --- |
| `products` | A price list: the CRM template has no record type for products. |
| `deal_products` | The products of a deal: the CRM template keeps lines only in a quote. |

- `stage_id` and `pipeline_id` hold the vendor’s ids. A word `Won` or `Lost` of `status` decides the stage; any other deal gets its `stage_id` as a new option until the names of the stages are put in its place.
- A lead becomes a deal in the stage `lead`: it has no stage of its own, and a deal without one is refused.
- `emails_all` and `phones_all` are the whole list as JSON text, the main address or number among them. A list over 500 characters, the most a text field takes, is left out as `too_long` and named in the row; the record comes in without it.
- The text of a note and of an activity is HTML and stays so.
- `lead_id` of an activity or a note leads to a deal as `deal_id` does, but to rows of another table, and one field reads one table: the link to a lead stays open.
- `owner_id` and `priority` of activities are in the fields of a real account; the fake names neither.

Limits:

- split-parent: a link is made only to an object that is read into the same project; without it the column stays open.
- missing-required: a person without a last name, an organization without a name, a deal or lead without a title, a deal without a stage, an activity without a subject and a note without text are refused by the store.
- currency: the annual revenue of an organization has no currency column, and a value may come without one; the currency of the workspace is taken.

## jobber-connected

No live account was available. The columns are those of the source; a custom field has its label and goes to the rules.

### clients

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `id` | | `sourceId` | `sources/jobber-fields.ts` |
| `isCompany` | | `is_company` | `sources/jobber-fields.ts` |
| `companyName` | | `company_name` | `sources/jobber-fields.ts` |
| `title` | | `salutation` | `sources/jobber-fields.ts` |
| `firstName` | | `first_name` | `sources/jobber-fields.ts` |
| `lastName` | | `last_name` | `sources/jobber-fields.ts` |
| `name` | | none: duplicate | `sources/jobber-fields.ts` |
| `secondaryName` | | none: duplicate | `sources/jobber-fields.ts` |
| `emails` | | `email` | `sources/jobber-fields.ts` |
| `emails_all` | | `more_emails` | `sources/jobber-fields.ts` |
| `phones` | | `phone` | `sources/jobber-fields.ts` |
| `phones_all` | | `more_phones` | `sources/jobber-fields.ts` |
| `billingAddress_street1` | | `billing_address` | `sources/jobber-fields.ts` |
| `billingAddress_street2` | | `billing_address` | `sources/jobber-fields.ts` |
| `billingAddress_city` | | `billing_address` | `sources/jobber-fields.ts` |
| `billingAddress_province` | | `billing_address` | `sources/jobber-fields.ts` |
| `billingAddress_postalCode` | | `billing_address` | `sources/jobber-fields.ts` |
| `billingAddress_country` | | `billing_address` | `sources/jobber-fields.ts` |
| `isLead` | | none: no place | `sources/jobber-fields.ts` |
| `isArchived` | | `archived` | `sources/jobber-fields.ts` |
| `balance` | | `account_balance` | `sources/jobber-fields.ts` |
| `tags` | | `tags` | `sources/jobber-fields.ts` |
| `createdAt` | | none: system | `sources/jobber-fields.ts` |
| `updatedAt` | | none: system | `sources/jobber-fields.ts` |
| `jobberWebUri` | | none: system | `sources/jobber-fields.ts` |

### requests

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `id` | | `sourceId` | `sources/jobber-fields.ts` |
| `title` | | `name` | `sources/jobber-fields.ts` |
| `requestStatus` | | `stage` | `sources/jobber-fields.ts` |
| `source` | | `lead_source` | `sources/jobber-fields.ts` |
| `client` | | `contact` | `sources/jobber-fields.ts` |
| `property` | | none: no place | `sources/jobber-fields.ts` |
| `contactName` | | none: no place | `sources/jobber-fields.ts` |
| `companyName` | | none: no place | `sources/jobber-fields.ts` |
| `email` | | none: no place | `sources/jobber-fields.ts` |
| `phone` | | none: no place | `sources/jobber-fields.ts` |
| `createdAt` | | none: system | `sources/jobber-fields.ts` |
| `updatedAt` | | none: system | `sources/jobber-fields.ts` |

### quotes

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `id` | | `sourceId` | `sources/jobber-fields.ts` |
| `quoteNumber` | | none: no place | `sources/jobber-fields.ts` |
| `title` | | `notes` | `sources/jobber-fields.ts` |
| `message` | | `notes` | `sources/jobber-fields.ts` |
| `quoteStatus` | | `status` | `sources/jobber-fields.ts` |
| `client` | | `contact` | `sources/jobber-fields.ts` |
| `property` | | none: no place | `sources/jobber-fields.ts` |
| `request` | | `deal` | `sources/jobber-fields.ts` |
| `amounts_subtotal` | | none: no place | `sources/jobber-fields.ts` |
| `amounts_discountAmount` | | none: no place | `sources/jobber-fields.ts` |
| `amounts_taxAmount` | | none: no place | `sources/jobber-fields.ts` |
| `amounts_depositAmount` | | none: no place | `sources/jobber-fields.ts` |
| `amounts_total` | | none: no place | `sources/jobber-fields.ts` |
| `discount_rate` | | none: no place | `sources/jobber-fields.ts` |
| `discount_type` | | none: no place | `sources/jobber-fields.ts` |
| `sentAt` | | `issued_on` | `sources/jobber-fields.ts` |
| `createdAt` | | none: system | `sources/jobber-fields.ts` |
| `updatedAt` | | none: system | `sources/jobber-fields.ts` |

### quote_lines

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `id` | | `sourceId` | `sources/jobber-fields.ts` |
| `quote` | | `quote` | `sources/jobber-fields.ts` |
| `name` | | `product` | `sources/jobber-fields.ts` |
| `description` | | `description` | `sources/jobber-fields.ts` |
| `quantity` | | `quantity` | `sources/jobber-fields.ts` |
| `unitPrice` | | `unit_price` | `sources/jobber-fields.ts` |
| `totalPrice` | | none: duplicate | `sources/jobber-fields.ts` |
| `category` | | none: no place | `sources/jobber-fields.ts` |
| `taxable` | | none: no place | `sources/jobber-fields.ts` |
| `optional` | | none: no place | `sources/jobber-fields.ts` |
| `recommended` | | none: no place | `sources/jobber-fields.ts` |
| `textOnly` | | none: no place | `sources/jobber-fields.ts` |

### client_notes

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `id` | | `sourceId` | `sources/jobber-fields.ts` |
| `client` | | `contact` | `sources/jobber-fields.ts` |
| `message` | | `body` | `sources/jobber-fields.ts` |
| `createdAt` | | none: system | `sources/jobber-fields.ts` |

| Left out | Reason |
| --- | --- |
| `properties` | Places of work: the CRM template has no record type for them, and as contacts they would be the same clients a second time. |
| `jobs` | Jobs: the CRM template has no record type for them. |
| `visits` | Visits: the CRM template has no record type for them. |
| `invoices` | Invoices: the CRM template has no record type for them. |
| `users` | Colleagues are members of the workspace, not records. |

- The statuses of a quote become ours where they say the same: `awaiting_response` is `sent`, `approved` and `converted` are `accepted`. A status of a request becomes a new stage of the same word.
- The day a quote was sent is the day in UTC.
- `emails_all` and `phones_all` are the whole list as JSON text, the main address or number among them. A list over 500 characters, the most a text field takes, is left out as `too_long` and named in the row; the record comes in without it.
- A client has no service address here: those are the rows of `properties`, which are left out. The clients file of Jobber brings them.

Limits:

- split-parent: a link is made only to an object that is read into the same project; without it the column stays open.
- missing-required: a client without a last name (a company entered without a person), a request without a title, a quote line without its quote, name, quantity or price, and a note without text are refused by the store.
- currency: Jobber names no currency; every amount is in that of the workspace.

## google_contacts-connected

No live account was available. The columns are those of the source.

### contacts

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `contact_source_id` | | `sourceId` | `sources/google_contacts.ts` |
| `resourceName` | | none: duplicate | `sources/google_contacts.ts` |
| `displayName` | | none: duplicate | `sources/google_contacts.ts` |
| `honorificPrefix` | | `salutation` | `sources/google_contacts.ts` |
| `givenName` | | `first_name` | `sources/google_contacts.ts` |
| `middleName` | | `first_name` | `sources/google_contacts.ts` |
| `familyName` | | `last_name` | `sources/google_contacts.ts` |
| `honorificSuffix` | | `name_suffix` | `sources/google_contacts.ts` |
| `nickname` | | `nickname` | `sources/google_contacts.ts` |
| `email` | | `email` | `sources/google_contacts.ts` |
| `emailAddresses` | | `more_emails` | `sources/google_contacts.ts` |
| `phone` | | `phone` | `sources/google_contacts.ts` |
| `phoneNumbers` | | `more_phones` | `sources/google_contacts.ts` |
| `organization` | | `company_name` | `sources/google_contacts.ts` |
| `jobTitle` | | `job_title` | `sources/google_contacts.ts` |
| `department` | | `department` | `sources/google_contacts.ts` |
| `organizations` | | none: duplicate | `sources/google_contacts.ts` |
| `address` | | `address` | `sources/google_contacts.ts` |
| `streetAddress` | | none: duplicate | `sources/google_contacts.ts` |
| `extendedAddress` | | none: duplicate | `sources/google_contacts.ts` |
| `poBox` | | none: duplicate | `sources/google_contacts.ts` |
| `postalCode` | | none: duplicate | `sources/google_contacts.ts` |
| `city` | | none: duplicate | `sources/google_contacts.ts` |
| `region` | | none: duplicate | `sources/google_contacts.ts` |
| `country` | | none: duplicate | `sources/google_contacts.ts` |
| `addresses` | | `other_address` | `sources/google_contacts.ts` |
| `birthday` | | none: private | `sources/google_contacts.ts` |
| `birthdayText` | | none: private | `sources/google_contacts.ts` |
| `note` | | `notes` | `sources/google_contacts.ts` |
| `url` | | `website` | `sources/google_contacts.ts` |
| `urls` | | none: open | `sources/google_contacts.ts` |
| `events` | | none: private | `sources/google_contacts.ts` |
| `relations` | | none: private | `sources/google_contacts.ts` |
| `userDefined` | | `custom_fields` | `sources/google_contacts.ts` |
| `memberships` | | `tags` | `sources/google_contacts.ts` |
| `updateTime` | | none: system | `sources/google_contacts.ts` |

| Left out | Reason |
| --- | --- |
| `contact_groups` | Labels: each contact brings its own as tags, and the CRM template has no record type for a label. |

- `emailAddresses`, `phoneNumbers`, `addresses` and `userDefined` are whole lists as JSON text. One of the first two over 500 characters, the most a text field takes, is left out as `too_long` and named in the row; the record comes in without it.
- `urls` is a list of web addresses as JSON text, and a field for one address would refuse every value of it: it stays open. `url` brings the main one.

Limits:

- missing-required: a contact without a family name is refused by the store.

## microsoft_contacts-connected

No live account was available. The columns are those of the source.

### contacts

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `id` | | `sourceId` | `sources/microsoft-contacts-parts.ts` |
| `parentFolderId` | | none: system | `sources/microsoft-contacts-parts.ts` |
| `folder` | | none: system | `sources/microsoft-contacts-parts.ts` |
| `displayName` | | none: duplicate | `sources/microsoft-contacts-parts.ts` |
| `fileAs` | | none: duplicate | `sources/microsoft-contacts-parts.ts` |
| `givenName` | | `first_name` | `sources/microsoft-contacts-parts.ts` |
| `middleName` | | `first_name` | `sources/microsoft-contacts-parts.ts` |
| `surname` | | `last_name` | `sources/microsoft-contacts-parts.ts` |
| `nickName` | | `nickname` | `sources/microsoft-contacts-parts.ts` |
| `initials` | | none: duplicate | `sources/microsoft-contacts-parts.ts` |
| `title` | | `salutation` | `sources/microsoft-contacts-parts.ts` |
| `generation` | | `name_suffix` | `sources/microsoft-contacts-parts.ts` |
| `yomiGivenName` | | `phonetic_name` | `sources/microsoft-contacts-parts.ts` |
| `yomiSurname` | | `phonetic_name` | `sources/microsoft-contacts-parts.ts` |
| `yomiCompanyName` | | none: duplicate | `sources/microsoft-contacts-parts.ts` |
| `email` | | `email` | `sources/microsoft-contacts-parts.ts` |
| `emailAddresses` | | `more_emails` | `sources/microsoft-contacts-parts.ts` |
| `phone` | | `phone` | `sources/microsoft-contacts-parts.ts` |
| `mobilePhone` | | none: duplicate | `sources/microsoft-contacts-parts.ts` |
| `businessPhones` | | `business_phone` | `sources/microsoft-contacts-parts.ts` |
| `homePhones` | | `home_phone` | `sources/microsoft-contacts-parts.ts` |
| `businessStreet` | | `address` | `sources/microsoft-contacts-parts.ts` |
| `businessCity` | | `address` | `sources/microsoft-contacts-parts.ts` |
| `businessState` | | `address` | `sources/microsoft-contacts-parts.ts` |
| `businessPostalCode` | | `address` | `sources/microsoft-contacts-parts.ts` |
| `businessCountryOrRegion` | | `address` | `sources/microsoft-contacts-parts.ts` |
| `homeStreet` | | `home_address` | `sources/microsoft-contacts-parts.ts` |
| `homeCity` | | `home_address` | `sources/microsoft-contacts-parts.ts` |
| `homeState` | | `home_address` | `sources/microsoft-contacts-parts.ts` |
| `homePostalCode` | | `home_address` | `sources/microsoft-contacts-parts.ts` |
| `homeCountryOrRegion` | | `home_address` | `sources/microsoft-contacts-parts.ts` |
| `otherStreet` | | `other_address` | `sources/microsoft-contacts-parts.ts` |
| `otherCity` | | `other_address` | `sources/microsoft-contacts-parts.ts` |
| `otherState` | | `other_address` | `sources/microsoft-contacts-parts.ts` |
| `otherPostalCode` | | `other_address` | `sources/microsoft-contacts-parts.ts` |
| `otherCountryOrRegion` | | `other_address` | `sources/microsoft-contacts-parts.ts` |
| `companyName` | | `company_name` | `sources/microsoft-contacts-parts.ts` |
| `department` | | `department` | `sources/microsoft-contacts-parts.ts` |
| `jobTitle` | | `job_title` | `sources/microsoft-contacts-parts.ts` |
| `officeLocation` | | `office_location` | `sources/microsoft-contacts-parts.ts` |
| `profession` | | `profession` | `sources/microsoft-contacts-parts.ts` |
| `businessHomePage` | | `website` | `sources/microsoft-contacts-parts.ts` |
| `manager` | | `manager` | `sources/microsoft-contacts-parts.ts` |
| `assistantName` | | `assistant` | `sources/microsoft-contacts-parts.ts` |
| `spouseName` | | none: private | `sources/microsoft-contacts-parts.ts` |
| `children` | | none: private | `sources/microsoft-contacts-parts.ts` |
| `imAddresses` | | `chat` | `sources/microsoft-contacts-parts.ts` |
| `categories` | | `tags` | `sources/microsoft-contacts-parts.ts` |
| `birthday` | | none: private | `sources/microsoft-contacts-parts.ts` |
| `birthdayText` | | none: private | `sources/microsoft-contacts-parts.ts` |
| `personalNotes` | | `notes` | `sources/microsoft-contacts-parts.ts` |
| `createdDateTime` | | none: system | `sources/microsoft-contacts-parts.ts` |
| `lastModifiedDateTime` | | none: system | `sources/microsoft-contacts-parts.ts` |

| Left out | Reason |
| --- | --- |
| `contact_groups` | Lists of contacts: the CRM template has no record type for them. |

- `businessPhones` and `homePhones` are lists as JSON text. One number is read; two or more are refused as `invalid_phone` and named in the row.
- `emailAddresses` is the whole list as JSON text, the main address among them, and `imAddresses` one too. A list over 500 characters, the most a text field takes, is left out as `too_long` and named in the row; the record comes in without it.

Limits:

- missing-required: a contact without a surname is refused by the store.
