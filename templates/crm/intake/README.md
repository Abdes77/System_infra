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

## Profiles

A profile is data: `profiles/<id>.json`, in the format of `profileSchema` of `@erp/intake`. Each has a section of its name here, and `tools/seed/crm-profiles.test.ts` holds the two against each other, against the record types of the template and against every fixture export. Whoever adds or changes a profile changes its section too:

- `### <table>` for each table that gives records, with every column the profile knows: the header as the vendor writes it, its other names, what it goes to and where the names come from. A column without a field says why: `none: system` (the old system's own bookkeeping), `none: duplicate` (says the same as a mapped column), `none: private` (nobody should import it unasked), `none: scale` (a number in a unit the field does not mean). Such a column is never filled and is shown to the person who imports.
- A table `Left out | Reason` of the tables that must not become records.
- `Limits:` with what the plan format cannot say for this system.

"memory" in `From` means that no page of the notes has the name. The notes are in `docs/design/part-40-vendors/`; a name they mark [M] comes from a third party or from memory and was not seen at the vendor.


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
| `Create date` | | none: system | `hubspot.md` 2.3 |

### leads

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Record ID` | `Post-ID` | `sourceId` | `hubspot.md` 2.3 |
| `Lead Name` | | `name` | `hubspot.md` 2.3 |
| `Lead Owner` | | `assignee`, `ownerId` | `hubspot.md` 2.3 |
| `Lead Pipeline` | | `pipeline` | `hubspot.md` 2.3 |
| `Lead Pipeline Stage` | | `status` | `hubspot.md` 2.3 |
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

The headers of the tables left out: `Name`, `SKU`, `Unit price`, `Unit cost`, `Billing frequency`, `Product type`, `Quantity`, `Unit discount` and `Net price` come from `hubspot.md` 2.3; those of tickets and quotes, and which columns products and line items share, come from memory.

- `Website URL` fills `website`; without that column the domain name does.
- A stage or an industry becomes an option of the template only when the word is the same; `Closed won` is `won`, `Closed lost` is `lost`. Every other word becomes a new option. `Task status` fills `done` (only `Completed` is done) and keeps its word in `status`.
- An owner is found by the e-mail address. An export that writes names instead leaves the column open.
- Notes, calls, e-mails and meetings are in no export of this system.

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
| `Person - Label` | | `tags` | `pipedrive.md` "Column headers", marked [M] |
| `Person - Owner` | | `owner`, `ownerId` | memory |

### organizations

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Organization - ID` | | `sourceId` | memory |
| `Organization - Name` | | `name` | `pipedrive.md` "Column headers", marked [M] |
| `Organization - Address` | | `address` | memory |
| `Organization - Label` | | `tags` | memory |
| `Organization - Owner` | | `owner`, `ownerId` | memory |

### deals

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Deal - ID` | | `sourceId` | `pipedrive.md` "Column headers", marked [M] |
| `Deal - Title` | | `name` | `pipedrive.md` "Column headers", marked [M] |
| `Deal - Value` | | `amount` | `pipedrive.md` "Column headers", marked [M] |
| `Deal - Currency` | `Currency`, `Currency code`, `Currency ISO code` | `currency` | `pipedrive.md` "Column headers", marked [M]; the other names memory |
| `Deal - Pipeline` | | `pipeline` | `pipedrive.md` "Column headers", marked [M] |
| `Deal - Stage` | | `stage` | `pipedrive.md` "Column headers", marked [M] |
| `Deal - Status` | | `stage` | `pipedrive.md` "Column headers", marked [M] |
| `Deal - Owner` | | `owner`, `ownerId` | `pipedrive.md` "Column headers", marked [M] |
| `Deal - Won time` | | `won_at` | `pipedrive.md` "Column headers", marked [M] |
| `Deal - Lost time` | | `lost_at` | memory |
| `Deal - Lost reason` | | `lost_reason` | memory |
| `Deal - Label` | | `tags` | memory |
| `Deal - Expected close date` | | `expected_close` | `pipedrive.md` "Column headers", marked [M] |
| `Deal - Source Channel` | | `lead_source` | `pipedrive.md` "Column headers", marked [M] |
| `Organization - Name` | | `company` | `pipedrive.md` "Column headers", marked [M] |
| `Person - Name` | | `contact` | `pipedrive.md` "Column headers", marked [M] |
| `Deal - Add time` | | none: system | `pipedrive.md` "Column headers", marked [M] |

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
| `Deal - Title` | | `deal` | memory |
| `Organization - Name` | | `company` | memory |
| `Person - Name` | | `contact` | memory |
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

Both headers of the table left out come from memory, by the pattern of the others.

- `Person - Email - Work` and `Person - Phone - Work` are taken when the plain column is not in the file.
- `Deal - Status` decides the stage of a deal that is won or lost; an open one has the word of its stage. A stage becomes an option of the template only when the word is the same, every other a new option. Deleted deals keep their stage too.
- Organizations and people are linked by name, since these files have no id of them. Of two with one name none is linked. A deal is linked by its id, without that column by its title.
- An owner or user is found by the e-mail address. An export that writes names instead leaves the column open.
- A due time and a location of an activity are named by no page and go through the rules, like a field of the customer's own.

Limits:

- split-parent: when people, organizations or deals come in several files, links to them are not made and stay open.
- missing-required: a person known by one word (no last name), an organization without a name, a deal without a title or stage, an activity without a subject and a note without text are refused by the store.
- currency: a deals file without `Deal - Currency` takes the currency of the workspace.

## salesforce

No real export file was available. The headers are the API names of the full backup (Data Export), the same in every language. The labels of a report export are no aliases: such a file has no ids and another form of dates, and the Swedish labels of the note (2.5) are guesses for reports.

A table is known by `SystemModstamp` and columns of its own object, so a list of people from elsewhere is none of them. Three of these columns keep out tables that look alike: `MailingCity` the users and campaign members (both may have `LastName` and `AccountId`), `Website` the quotes and orders (both have `Name` and `BillingCity`), `IsPrivate` the posts of the feed (`Title`, `Body`, `ParentId`). An export made without one of them is not recognised and goes to the rules.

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
| `LastName` | | none: duplicate | `salesforce.md` 2.4, marked [M] |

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
| `CurrencyIsoCode` | | none: system | `salesforce.md` 2.4, marked [M] |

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
| `Status` | | `status` | `salesforce.md` 2.4 |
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
| `Jigsaw` | | none: system | `salesforce.md` 2.4 |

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

The headers that recognise the tables left out, and the reasons to leave them out, rest on memory of the API for campaigns, campaign members and quotes.

- `IsWon` decides the stage of an opportunity first, then `IsClosed` (lost); else `StageName` does.
- A task is done by `IsClosed`, without it by the word `Completed` in `Status`.
- Times of day are UTC.

Limits:

- mixed-ids: `WhatId` of a task and `ParentId` of a note may name records of several types, and `WhoId` of a task a lead, for which a task has no field; each link is tried, and the notices of those that find nothing are false alarms.
- split-parent: when a table that links point at comes in several files, those links are not made and stay open.
- missing-required: a contact without a last name, a lead or account without a name, an opportunity without a name or stage, a task without a subject and a note without title and text are refused by the store.
- row-filter: converted leads and private notes are not left out; the fields `converted` and `private` mark them.
- currency: without `CurrencyIsoCode` an amount takes the currency of the workspace.

## zoho-crm

No real export file was available. The headers are the field labels in English; a customer who renamed a field, or whose account is in another language, exports other headers, and no label was translated.

A table is known by `Record Id` and columns of its own module: accounts, leads and tasks by the name column of their owner, contacts by `Account Name` (HubSpot has a `Contact owner` too). No `.id` column is needed, since the note could not confirm their headers.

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
| `Shipping Country` | | `shipping_address` | `zoho-crm.md` 2.4, marked [M] |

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
| `Other Country` | | `other_address` | `zoho-crm.md` 2.4, marked [M] |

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
| `Lead Status` | | `status` | `zoho-crm.md` 2.4, marked [M] |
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
| `Country` | | `address` | `zoho-crm.md` 2.4, marked [M] |

### deals

| Column | Aliases | Goes to | From |
| --- | --- | --- | --- |
| `Record Id` | | `sourceId` | `zoho-crm.md` 2.4, marked [M] |
| `Deal Owner.id` | | `owner`, `ownerId` | `zoho-crm.md` 2.4, marked [M] |
| `Deal Owner` | | none: duplicate | `zoho-crm.md` 2.4, marked [M] |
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
| `Contact Name` | | none: duplicate | `zoho-crm.md` 2.4, marked [M] |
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
| `Contact Name` | | none: duplicate | `zoho-crm.md` 2.4, marked [M] |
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

- A link is made by the `.id` column; without it by the name, where the file of the other module has a column with that name. Contacts have no column with the whole name, so a `Contact Name` alone links nothing.
- An export without `Record Id`, without the owner of accounts, leads or tasks, or without the account of contacts is not recognised and goes to the rules.

Limits:

- mixed-ids: `Related To.id` of a task and `Parent ID` of a note may name records of several modules; each link is tried, and the notices of those that find nothing are false alarms.
- split-parent: when a module that links point at comes in several files, those links are not made and stay open.
- missing-required: a contact without a last name, a lead or account without a name, a deal without a name or stage, a task without a subject and a note without title and content are refused by the store.
- currency: an export without a `Currency` column takes the currency of the workspace.
