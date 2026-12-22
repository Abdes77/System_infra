# Salesforce (Sales Cloud): vendor notes for part 40

Written 21 December 2026 for the builders of TIMPP (export files) and TIMPV4 (connected). Facts about
the outside system only; the design is `docs/design/part-40.md`.

**Read this first: how far the facts were checked.** The three Salesforce documentation hosts tried
(`help.`, `developer.` and `resources.docs.salesforce.com`) could not be opened from the machine that
wrote this file: its network settings do not allow them. So no Salesforce documentation page, and no
Salesforce contract, was read at source. What was read at source is Salesforce's own code on GitHub,
three client libraries and this repository.

| Mark | Means |
| --- | --- |
| [S1] … | Read at source on 21 December 2026. The number points to section 8.1 |
| [W1] … | Seen only in a search result: a search tool's summary or quote of a **Salesforce** page that was not opened. Section 8.2. Good enough to plan with, not to build on |
| [T1] … | The same, but of a page of **someone else**, not the vendor. Section 8.3 |
| [M] | From memory, not checked |
| [R] | Read in this repository |
| [D] | A proposal or a conclusion of this file, not a fact about the vendor |

A mark at the end of a sentence covers the sentence; in a table, the mark column covers the row.

**Four findings that change the plan**

1. **The API terms appear to forbid an app like ours unless we join their partner programme, and
   perhaps even then.** Section 6.1. It needs a lawyer's reading before TIMPV4 is started.
2. **The connected route needs more than a host rule (M9).** Salesforce now demands token rotation and
   either a fixed outgoing address or proof-of-possession tokens, and our OAuth code refuses the
   latter. Section 3.3.
3. **Small customers often have no API at all.** The export files are the main road, not the fallback.
   Section 6.3.
4. **There is no read-only scope.** Section 3.2.

## 1. Who uses it and what a small company keeps in it

Salesforce is a CRM sold from very small to very large companies. The small-company plans are Free
Suite, Starter Suite and Pro Suite; the older and larger ones are Professional, Enterprise and Unlimited
[W22] [W23]. Customers can rename the objects and add their own, so the words below are the defaults [M].

| Word in the app | API name | What a small company keeps there | Mark |
| --- | --- | --- | --- |
| Account | `Account` | Companies. With "Person Accounts" on, also private people (`IsPersonAccount`) | name [S5], rest [M] |
| Contact | `Contact` | People at an account | name [S5], rest [M] |
| Lead | `Lead` | A person and company not yet qualified. "Converting" it makes an account, a contact and maybe an opportunity | name [S5], rest [M] |
| Opportunity | `Opportunity` | A deal with stage, amount and close date | name [S5], rest [M] |
| Task | `Task` | To-dos, and also logged calls and logged e-mails | name [S5], rest [M] |
| Event | `Event` | Calendar meetings | name [S5], rest [M] |
| Note (old) | `Note` | Plain text notes of the old kind | name [S5], rest [M] |
| Note (new) | `ContentNote` | Rich text notes; stored as a kind of file | [W16] |
| Attachment (old) | `Attachment` | Files of the old kind | name [S5], rest [M] |
| File | `ContentDocument`, `ContentVersion`, `ContentDocumentLink` | Files: the document, each version, and which records it belongs to | names [S5], rest [M] |
| Product, Price Book | `Product2`, `Pricebook2`, `PricebookEntry` | Products and price lists | names [S5], rest [M] |
| Opportunity Product | `OpportunityLineItem` | Product lines on a deal | name [S5], rest [M] |
| Contact Role | `OpportunityContactRole` | Which people belong to a deal, in which role | name [S5], rest [M] |
| Quote, Quote Line Item | `Quote`, `QuoteLineItem` | Quotes. The feature is switched on by an admin, so the objects may be missing | names [W15], rest [M] |
| Campaign | `Campaign`, `CampaignMember` | Marketing lists | names [S5], rest [M] |
| Case | `Case` | Support tickets | name [S5], rest [M] |
| User | `User` | Colleagues, active or not | name [S5], rest [M] |

A record id is 15 or 18 characters. The 18-character form is safe where upper and lower case are not
told apart, and it is what exports and the API give. Reports can show the 15-character form. The first
three characters tell the object: `001` account, `003` contact, `00Q` lead, `006` opportunity, `00T`
task, `00U` event, `005` user, `00G` queue or group, `069` document, `068` document version [M].

## 2. Export by hand

There are three ways. The first is the one to ask the customer for.

### 2.1 Data Export (the full backup): ask for this one

| Point | Fact | Mark |
| --- | --- | --- |
| Where | Setup, search "Data Export", then Export Now or Schedule Export | [W1] [W2] |
| Who may | Needs the permission "Weekly Data Export"; by default only System Administrators have it | [W2] |
| How often | Weekly (every 7 days): Enterprise, Performance, Unlimited. Monthly (every 29 days): all editions except Database.com | [W2] |
| Free, Starter and Pro Suite | "All editions" should include them; no page naming them was found. Check in a trial | not found |
| What comes | An e-mail with a link when ready; then one or more zip files on the same Setup page | [W1], page [M] |
| Size | Each zip up to about 512 MB; more data gives more zips | [W2] |
| Files in a zip | Several CSV files. One third party says a CSV stops at about 150 MB, so expect one object in several files | [W2] [T1] |
| Zip name | `WE_<organisation id>_<number>.ZIP` for a weekly one, perhaps `ME_…` for a monthly one. A search did not confirm it: never recognise the export by the zip's name | [M] |
| How long it stays | 48 hours after the e-mail, weekends not counted; gone sooner if a new export is queued | [W1] [W3] |
| Download pace | Since Winter '26 one file at a time, about 60 seconds between two, otherwise an HTTP 429 | [T2] |
| CSV names | API name of the object: `Account.csv`, `Contact.csv`, `ContentVersion.csv` | [T3] (community post on the vendor's site) |
| CSV names of custom objects | `Name__c.csv` | [M] |
| Headers | API names of the fields (`AccountId`, `StageName`, `My_Field__c`), the same in every language | [M] |
| Separator and quotes | Comma; every value in double quotes; line breaks inside values unless the option below is ticked | [M] |
| Encoding | Chosen by the person from a list; UTF-8 and ISO-8859-1 are among the choices | [W1], names [T4] |
| Options | "Include images, documents, and attachments", "Include Salesforce Files and Salesforce CRM Content document versions", "Replace carriage returns with spaces", then all data or chosen objects | [W1], last part [M] |
| Dates | `2026-01-31`; date and time `2026-01-31 09:15:00` in UTC without a zone sign | [M] |
| Numbers | Decimal point, no thousands separator, no currency sign | [M] |
| Yes/no | `1` and `0` here; `true` and `false` from Data Loader and the API. Accept both | [M] |

**Files in the export.** With the options ticked, the zip has a folder `ContentVersion` [T3] and a folder
for the old attachments, named `Attachments` [T3]. The files in them are named by record id, with no
usable name or extension [T3]. The real name is in the CSV: `ContentVersion.csv` has `Title`,
`PathOnClient`, `FileExtension`; `Attachment.csv` has `Name`, `ContentType` [S5]. Which records a file
belongs to is in `ContentDocumentLink.csv` (`ContentDocumentId`, `LinkedEntityId`) and, for old
attachments, in `ParentId` [S5]. If the link file is missing in a real export, `FirstPublishLocationId`
of `ContentVersion` is the only parent known [D].

**What it leaves out:** formula fields and roll-up summary fields [T5]; deleted records in the bin [T5];
field history, unless the history objects are ticked [M]; settings such as stages, page layouts and field
types [M]. A stage or status is there only as text on the records [D].

Tell the customer [D]: choose UTF-8, tick both file options, do **not** tick the carriage-return option,
include all data, download all zips within two days.

### 2.2 Report export (what most people without admin rights have)

| Point | Fact | Mark |
| --- | --- | --- |
| Where | Open a report, menu, Export | [M] |
| Two kinds | "Formatted Report" (Excel) and "Details Only" (`.xlsx`, `.xls` or `.csv`) | [W4], `.xlsx` only for Formatted [M] |
| Row limits | Formatted, and Details Only as `.xlsx`: 100,000 rows and 100 columns. Details Only as `.csv` or `.xls`: no limit stated | [W4] |
| Long text | Cut to 255 characters in Formatted and `.xlsx`; whole in Details Only `.csv` | [W5] |
| Encoding | Chosen by the person for `.csv` and `.xls` | [W4] |
| Headers | The field **labels**, not the API names | [M] |
| Language of headers | Labels follow the language of the person who exports. No vendor page saying so for reports was found | [M] |
| Dates and numbers | Follow the person's locale (Swedish: `2026-01-31`, decimal comma; US: `1/31/2026`) | [M] |
| Separator | Can follow the locale (semicolon where the decimal sign is a comma). Detect it, never assume | [M] |
| Extra rows | Formatted: title and filter rows above, totals and a footer below. Details Only: about five rows at the bottom (report name, a confidentiality line, who made it and when) unless an org setting removes them | five rows [T6], rest [M] |
| Ids | Only if the person added "Account ID", "Contact ID" and so on as columns; often 15 characters | [M] |

A report joins objects, so one row can hold a deal, its account and its contact. It is not one object per
file. A report without ids can only be matched by name or e-mail [D].

### 2.3 Data Loader and other tools

Data Loader is the vendor's free desktop program. It writes one CSV per query. The header is the API name
as asked for in the query, upper or lower case as typed [M]. Its date and time form is
`yyyy-MM-dd'T'HH:mm:ss.SSS` with a zone (seen as a formatter in its settings code) [S6]; that this is the
form in the CSV is [M]. It can write UTF-8 (a setting) [S6]. It does not fetch the files themselves [W6].
It needs the API, so it does not work on plans without API access [M]. A list view cannot be exported to a
file in the standard app; it can only be printed or copied [M].

### 2.4 Column headers per object

API names were read in the type file of the `jsforce` library [S5]. That file is generated from a real
org and does not list everything. Quote fields are not in it and are marked apart. The English labels are
**all [M]** except the four that searches confirmed: Lead "First Name", "Last Name", "Lead Source",
"Lead Owner" [W7]. Labels differ a little between the page and reports ("Email" on the page, "Email" or
"Email Address" elsewhere). The builder should make the label list from one real `describe` answer
(section 3.6), which holds `name` and `label` for every field.

**Account** [S5]: `Id`, `Name` (Account Name), `Type` (Account Type / Type), `ParentId` (Parent
Account), `Industry` (Industry), `Phone` (Account Phone / Phone), `Fax` (Fax), `Website` (Website),
`BillingStreet` (Billing Street), `BillingCity` (Billing City), `BillingState` (Billing State/Province),
`BillingPostalCode` (Billing Zip/Postal Code), `BillingCountry` (Billing Country), the same with
`Shipping…`, `AnnualRevenue` (Annual Revenue), `NumberOfEmployees` (Employees), `Description` (Account
Description / Description), `AccountSource` (Account Source), `SicDesc` (SIC Description), `OwnerId` (Account
Owner), `CreatedDate` (Created Date), `CreatedById` (Created By), `LastModifiedDate` (Last Modified Date),
`LastModifiedById` (Last Modified By), `SystemModstamp`, `LastActivityDate` (Last Activity), `IsDeleted`,
`MasterRecordId`, `Jigsaw` (Data.com Key). There is no e-mail field on a standard account [S5].

**Contact** [S5]: `Id`, `AccountId` (Account Name), `Salutation` (Salutation), `FirstName` (First Name),
`LastName` (Last Name), `Name` (Name / Full Name), `Email` (Email), `Phone` (Business Phone / Phone),
`MobilePhone` (Mobile / Mobile Phone), `HomePhone` (Home Phone), `OtherPhone` (Other Phone), `Fax`,
`Title` (Title), `Department` (Department), `ReportsToId` (Reports To), `AssistantName` (Assistant),
`AssistantPhone` (Asst. Phone), `Birthdate` (Birthdate), `LeadSource` (Lead Source), `Description` (Contact
Description / Description), `MailingStreet`, `MailingCity`, `MailingState`, `MailingPostalCode`, `MailingCountry`
(Mailing …), the same with `Other…`, `HasOptedOutOfEmail` (Email Opt Out), `HasOptedOutOfFax` (Fax Opt
Out), `DoNotCall` (Do Not Call), `IsEmailBounced`, `EmailBouncedReason`, `EmailBouncedDate`, `IndividualId`,
`OwnerId` (Contact Owner), and the system fields as above.

**Lead** [S5]: `Id`, `Salutation`, `FirstName` (First Name), `LastName` (Last Name), `Name`, `Title`,
`Company` (Company / Account, or Company), `Street`, `City`, `State`, `PostalCode` (Zip/Postal Code [W7]),
`Country`, `Phone`, `Email`, `Website`, `Description`, `LeadSource` (Lead Source), `Status` (Lead Status),
`Industry`, `Rating` (Rating), `AnnualRevenue`, `NumberOfEmployees` (No. of Employees), `IsConverted`
(Converted), `ConvertedDate`, `ConvertedAccountId`, `ConvertedContactId`, `ConvertedOpportunityId`,
`IsUnreadByOwner`, `OwnerId` (Lead Owner), system fields. Many orgs also show `MobilePhone`, `Fax`,
`HasOptedOutOfEmail` and `DoNotCall` on leads [M]; they are missing from the file read [S5].

**Opportunity** [S5]: `Id`, `AccountId` (Account Name), `Name` (Opportunity Name), `StageName` (Stage),
`Amount` (Amount), `Probability` (Probability (%)), `CloseDate` (Close Date), `Type` (Type), `NextStep`
(Next Step), `LeadSource`, `IsClosed` (Closed), `IsWon` (Won), `ForecastCategory`, `ForecastCategoryName`
(Forecast Category), `CampaignId` (Primary Campaign Source), `HasOpportunityLineItem`, `Pricebook2Id`
(Price Book), `Description`, `OwnerId` (Opportunity Owner), `FiscalYear`, `FiscalQuarter`, system fields.
`ExpectedRevenue` (Expected Revenue), `TotalOpportunityQuantity` (Quantity) and `ContactId` exist too [M].
There is **no lost-reason field** as standard [S5]; companies add their own.

**Task** [S5]: `Id`, `WhoId` (Name: a contact or lead), `WhatId` (Related To: account, opportunity or
other), `Subject` (Subject), `ActivityDate` (Due Date Only / Due Date), `Status` (Status), `Priority`
(Priority), `IsHighPriority`, `IsClosed` (Closed), `Description` (Comments), `AccountId`, `TaskSubtype` (Task
Subtype), `CallType` (Call Type), `CallDurationInSeconds` (Call Duration), `CallDisposition` (Call Result),
`CallObject`, `ReminderDateTime`, `IsReminderSet`, the `Recurrence…` fields, `IsArchived`, `OwnerId`
(Assigned To), system fields. `CompletedDateTime` exists in newer versions [M].

**Event** [S5]: `Id`, `WhoId`, `WhatId`, `Subject`, `Location` (Location), `IsAllDayEvent` (All-Day Event),
`ActivityDateTime`, `ActivityDate`, `StartDateTime` (Start), `EndDateTime` (End), `DurationInMinutes`
(Duration), `Description`, `IsPrivate` (Private), `ShowAs` (Show Time As), `IsChild`, `IsGroupEvent`,
`EventSubtype`, `Recurrence…`, `IsArchived`, `OwnerId` (Assigned To), system fields.

**Note** (old) [S5]: `Id`, `ParentId`, `Title` (Title), `Body` (Body), `IsPrivate` (Private), `OwnerId`,
system fields.

**ContentNote** (new): `Id`, `Title`, `Content`, `TextPreview`, `OwnerId`, `CreatedDate`,
`LastModifiedDate`, `LatestPublishedVersionId` [M]. The vendor page speaks of a body reached through a
lookup [W16]. `Content` is HTML, given as base64 or as an address to fetch [M]. In the full export, new
notes are likely to appear as rows of `ContentVersion` with file type `SNOTE` [M]: check on a real export.

**Attachment** [S5]: `Id`, `ParentId`, `Name` (File Name), `ContentType`, `BodyLength`, `Body`,
`Description`, `IsPrivate`, `OwnerId`, system fields.

**ContentVersion** [S5]: `Id`, `ContentDocumentId`, `IsLatest`, `VersionNumber`, `Title`, `Description`,
`PathOnClient`, `FileType`, `FileExtension`, `ContentSize`, `Checksum`, `VersionData`,
`FirstPublishLocationId`, `Origin`, `ContentLocation`, `ContentUrl`, `TagCsv`, `TextPreview`, `OwnerId`,
system fields.

**ContentDocumentLink** [S5]: `Id`, `LinkedEntityId`, `ContentDocumentId`, `ShareType`, `Visibility`,
`IsDeleted`, `SystemModstamp`.

**Quote**: `QuoteNumber` (Quote Number), `ExpirationDate` (Expiration Date), `Status` (Status), `Subtotal`,
`Discount`, `TotalPrice` (Total Price), `GrandTotal` (Grand Total): seen in a search on the vendor's pages
[W15]. `Id`, `Name` (Quote Name), `OpportunityId`, `AccountId`, `ContactId`, `Pricebook2Id`, `IsSyncing`,
`Tax`, `ShippingHandling`, `Description`, `Email`, `Phone`, `BillingName`, `BillingStreet` and the rest of the
address, `QuoteToName`, `OwnerId`: [M].

**QuoteLineItem** [M]: `Id`, `QuoteId`, `LineNumber`, `SortOrder`, `Product2Id`, `PricebookEntryId`,
`OpportunityLineItemId`, `Quantity`, `UnitPrice` (Sales Price), `ListPrice`, `Discount`, `Subtotal`,
`TotalPrice`, `ServiceDate`, `Description` (Line Item Description).

**Product2** [S5]: `Id`, `Name` (Product Name), `ProductCode` (Product Code), `Description` (Product
Description), `IsActive` (Active), `Family` (Product Family), `StockKeepingUnit` (Product SKU),
`QuantityUnitOfMeasure`, `DisplayUrl`, `ExternalId`, `IsArchived`.
**Pricebook2** [S5]: `Id`, `Name`, `IsActive`, `IsStandard`, `Description`, `IsArchived`.
**PricebookEntry** [S5]: `Id`, `Name`, `Pricebook2Id`, `Product2Id`, `ProductCode`, `UnitPrice` (List Price),
`IsActive`, `UseStandardPrice`.
**OpportunityLineItem** [S5]: `Id`, `OpportunityId`, `SortOrder`, `PricebookEntryId`, `Product2Id`,
`ProductCode`, `Name`, `Quantity`, `UnitPrice` (Sales Price), `ListPrice`, `TotalPrice`, `ServiceDate`,
`Description` (Line Description). `Discount` too [M].
**OpportunityContactRole** [S5]: `Id`, `OpportunityId`, `ContactId`, `Role`, `IsPrimary`.
**Campaign** [S5]: `Id`, `Name`, `ParentId`, `Type`, `Status`, `StartDate`, `EndDate`, `ExpectedRevenue`,
`BudgetedCost`, `ActualCost`, `NumberSent`, `IsActive`, `Description`, `OwnerId`, the counting fields.
**CampaignMember** [S5]: `CampaignId`, `LeadId`, `ContactId`, `Status`, `HasResponded`, `FirstRespondedDate`.
**Case** [S5]: `Id`, `CaseNumber`, `ContactId`, `AccountId`, `ParentId`, `SuppliedName`, `SuppliedEmail`,
`SuppliedPhone`, `SuppliedCompany`, `Type`, `Status`, `Reason`, `Origin`, `Subject`, `Priority`,
`Description`, `IsClosed`, `ClosedDate`, `IsEscalated`, `OwnerId`, system fields.
**User** [S5]: `Id`, `Username`, `FirstName`, `LastName`, `Name`, `Email`, `Title`, `Department`,
`Division`, `CompanyName`, `Phone`, `MobilePhone`, `Alias`, `IsActive`, `UserType`, `UserRoleId`, `ProfileId`,
`ManagerId`, `TimeZoneSidKey`, `LocaleSidKey`, `LanguageLocaleKey`, `LastLoginDate`.
`Username` looks like an e-mail address but need not be one: invite by `Email` [M].

With several currencies on, `CurrencyIsoCode` is added to every object with money [M]. With record types
on, `RecordTypeId` is added [M]. Person accounts add `IsPersonAccount`, `PersonEmail`, `FirstName`,
`LastName` and more on Account [M]. State and country lists add `…StateCode` and `…CountryCode` [M].
A field from an installed package has a prefix: `prefix__Name__c` [M].

### 2.5 Fingerprints and Swedish headers

The full export is recognised by file names plus API-name headers: `Account.csv` with `Id`, `IsDeleted`,
`MasterRecordId`, `SystemModstamp`; `Opportunity.csv` with `StageName` and `CloseDate` [D]. `SystemModstamp`
together with 18-character ids is a strong sign of Salesforce on its own [D].

Swedish (`sv`) is a fully supported language of the vendor [W8], so report headers can be Swedish. No
vendor page listing the Swedish labels was found. These are guesses from memory; use them only as hints
for the header dictionary and replace them from a real org (`describe` with the language header, 3.6):

| English | Swedish | Mark |
| --- | --- | --- |
| Account, Account Name | Konto, Kontonamn | [M] |
| Contact, First Name, Last Name | Kontakt, Förnamn, Efternamn | [M] |
| Lead, Lead Status, Lead Source | Lead, Leadstatus, Leadkälla | [M] |
| Opportunity, Opportunity Name | Affärsmöjlighet, Affärsmöjlighetsnamn | [M] |
| Stage, Close Date, Amount, Probability (%) | Fas, Slutdatum or Stängningsdatum, Belopp, Sannolikhet (%) | [M] |
| Task, Subject, Due Date, Priority | Uppgift, Ämne, Förfallodatum, Prioritet | [M] |
| Email, Phone, Mobile | E-post, Telefon, Mobil | [M] |

## 3. API for reading

### 3.1 Hosts

**There is one sign-in host for all customers and one API host per customer.**

| Who | Host | Mark |
| --- | --- | --- |
| Sign-in, production, developer and most trial orgs | `login.salesforce.com` | [S1] [W9] |
| Sign-in, sandboxes | `test.salesforce.com` | [S1] [W9] |
| Production org | `<name>.my.salesforce.com` | [W10] |
| Sandbox | `<name>--<sandbox>.sandbox.my.salesforce.com` | [W10] |
| Developer Edition | `<name>.develop.my.salesforce.com`; the name often ends in `-dev-ed` | [W11], ending [W12] |
| Developer Edition of the older form | `<name>-dev-ed.my.salesforce.com` | [W12] |
| Scratch org (developers' throwaway) | `<name>.scratch.my.salesforce.com` | word `scratch` [W11], full form [S1] (comment) |
| Demo org | `<name>.demo.my.salesforce.com` | word `demo` [W11], full form [M] |
| Patch org (package makers) | `<name>.patch.my.salesforce.com` | word `patch` [W11], full form [M] |
| Trailhead playground | `<name>.trailblaze.my.salesforce.com` | word `trailblaze` [W11], full form [M] |
| Free org | `<name>.free.my.salesforce.com`. The vendor lists a partition `free`; one summary calls `free` and `sfdctest` internal only | conflicting [W11] [W12] |
| Trial of a paid edition, Free Suite | probably the production form; not found | not found |
| Old suffixes | `cloudforce.com`, `database.com`; must have moved to `my.salesforce.com` with enhanced domains | [W10] [W13] |
| Suffix for orgs with their own certificate | `<name>.my-salesforce.com` (a hyphen, a **different domain**) | [S1] [W13] |
| Old instance hosts | `na1.salesforce.com`, `eu5…`, `cs12…`, `usa77…` | [W14] |
| US defence cloud | `<name>.my.salesforce.mil`, Lightning on `lightning.crmforce.mil` | [S1] |
| Government Cloud (Plus) | A sign-in host of its own; `login.salesforce.com` does not work for it | [W17], exact host not found |
| China (run on Alibaba Cloud) | `<name>.my.sfcrmproducts.cn`, Lightning on `lightning.sfcrmapps.cn` | [S1] |
| Hyperforce (their newer hosting) | No host of its own; the My Domain form stays | [M] |

Old instance hosts: a **wrong** one stopped being redirected for API calls in production with Spring '26
and is switched off step by step after Winter '27; a **right** one still works, but the vendor may move an
org at any time and advises the My Domain address [W14]. One result says Summer '26 instead of Winter '27
for the same step [W18]; the first page was more specific. Refuse them [D].

**Addresses a customer may paste** [D]. Take the name out of them; never call them:

| Pasted | Is | Do |
| --- | --- | --- |
| `<x>.lightning.force.com/…` | The normal app address; `<x>` is everything before `.lightning.force.com`, partition included | Turn into `<x>.my.salesforce.com` (the vendor's code does the reverse swap [S1]) |
| `<x>.my.salesforce.com/…` | The login and API address | Use `<x>` |
| `<x>.my.salesforce-setup.com` | The Setup pages [M] | Turn into `<x>.my.salesforce.com` |
| `<x>.file.force.com`, `<x>.vf.force.com`, `<x>.my.site.com`, `<x>.my.salesforce-sites.com` | Files, custom pages, public sites [T7] | Refuse |

**What `instance_url` in the token answer can be.** It is a required part of the answer [S4]. The vendor's
examples show a My Domain address in the web server flow and an instance address
(`yourInstance.salesforce.com`) in the client credentials flow, and Government pages accept either [W19].
A user of an outside community can get `sfdc_community_url` beside it [S4], a `my.site.com` address [W19].
A Lightning address is not valid for API calls; `jsforce` refuses it outright [S3]. The vendor's own library
uses the `instance_url` as given after checking only that the name resolves [S2]; that is not enough for us.

**Is it safe to follow `instance_url`? Yes, inside one pattern, and not otherwise** [D]:

- It comes over TLS from a fixed vendor host, not from the customer. A pasted address is never followed.
- `my.salesforce.com` is the vendor's own zone. A customer picks one label in it and cannot point it at a
  server of its own [M].
- Never allow `*.salesforce.com` or `*.force.com`. The vendor's code lists names under them that belong to
  its own inside: `.internal.salesforce.com`, `.localhost.sfdcdev.salesforce.com` (called "local"),
  `.vpod.`, `.stm.`, `.blitz.`, `.pc-rnd.` [S1]. A name for "localhost" is exactly what an attacker wants.
  `force.com` and `site.com` also carry pages written by customers [M].

**Proposed rule for M9** [D]: after the token exchange, read `instance_url`; it must be `https`, no user
info, port, path beyond `/`, query or fragment; lower-case the host; it must match the pattern below in
full; store it on the connection together with the organisation id from the `id` address (its form is
`…/id/<orgID>/<userID>` [S4]). At every refresh check it again: a new host inside the pattern with the same
organisation id replaces the old one; another organisation id ends the connection. The gate still resolves
the name and refuses private addresses, and never follows a redirect to another host.

```
^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.(?:sandbox|develop|scratch|demo|patch|trailblaze|free))?\.my\.salesforce\.com$
```

Paths must be limited too: `nextRecordsUrl` is a path on the same host [M]. Join it to the stored host and
require the prefix `/services/data/v` before calling [D].

**Allow-list**

| Pattern | Purpose | Source | Mark |
| --- | --- | --- | --- |
| `login.salesforce.com` (exact) | Sign-in, token, refresh, revoke | vendor code | [S1] |
| `test.salesforce.com` (exact) | The same for sandboxes; only for our own live test, off for customers | vendor code | [S1], limit [D] |
| `<name>.my.salesforce.com` | API and file bytes, production | search on vendor help | [W10] |
| `<name>.develop.my.salesforce.com` | Our developer org | search on vendor docs | [W11] |
| `<name>.sandbox.my.salesforce.com` | Our own or a customer's sandbox | search on vendor help | [W10] |
| `.scratch.`, `.demo.`, `.patch.`, `.trailblaze.`, `.free.` forms | Leave out until someone needs one; `.free.` first if Free Suite turns out to use it | search on vendor docs | [W11] |

**Refuse** [D]: `*.salesforce.com` as a whole, any instance host, `*.force.com`, `*.lightning.force.com`,
`*.site.com`, `*.salesforce-sites.com`, `*.documentforce.com`, `*.cloudforce.com`, `*.database.com`,
`*.my-salesforce.com`, `*.salesforce.mil`, `*.crmforce.mil`, `*.sfcrmproducts.cn`, `*.sfcrmapps.cn`, any IP
address, any port. A customer on one of these gets a clear message and the file road.

**File downloads.** Reading a file through the REST path of 3.7 answers with the bytes from the API host
itself [M]. No sign of a redirect to `file.force.com` was found, nor proof that there is none: check it
live, and treat a redirect as an error until then [D].

### 3.2 Signing in and scopes

OAuth 2, "web server flow" (authorization code) with PKCE.

| Step | Address (on `login.` or the My Domain host) | Mark |
| --- | --- | --- |
| Authorize | `/services/oauth2/authorize` with `response_type=code`, `client_id`, `redirect_uri`, `scope`, `state`, `code_challenge`, `code_challenge_method=S256` | path and most fields [S4], last field [M] |
| Token | `POST /services/oauth2/token`, `grant_type=authorization_code`, `code`, `code_verifier`, `client_id`, `client_secret`, `redirect_uri` | [S4] |
| Refresh | the same address, `grant_type=refresh_token`, `refresh_token`, `client_id`, `client_secret` | [S4] |
| Revoke | `/services/oauth2/revoke`, form field `token` | path [S4], field [M] |
| Who signed in | `/services/oauth2/userinfo`; or the `id` address in the token answer | [M], `id` [S4] |

`jsforce` sends the client id and secret in the form body [S4]; use `clientAuth: 'body'` [D].

The token answer holds `access_token`, `refresh_token` (if asked for), `instance_url`, `id`, `issued_at`,
`signature`, `scope` [S4], `token_type` [W19]. **It has no `expires_in`** in the type read [S4]. The access
token lives as long as the org's session setting, 2 hours by default, 15 minutes to 24 hours by choice of
the org [M]. An expired one gives HTTP 401 [S3] with `INVALID_SESSION_ID` [M].

| Scope | Gives | Ask for it? | Mark |
| --- | --- | --- | --- |
| `api` | All data the person may use, through REST, Bulk 2.0 and more: read **and write** | yes | [W20], write [M] |
| `refresh_token` (the same as `offline_access`) | A refresh token | yes | [W20] |
| `id` (`profile`, `email`, `address`, `phone` are synonyms) | The identity address | no; asking for `openid` or `id` is only needed to show who signed in | [W20], advice [D] |
| `full` | Everything; does not give a refresh token by itself | never | [W20], never [S7] |
| `web` | Use of the token in a browser session | never | [M] |

**There is no read-only scope.** None was found in the vendor's list [W20], and none is known [M]. Other
ways to read only:

1. The customer's admin makes a user (or a permission set) with only "API Enabled", "View All" on the
   objects, or "View All Data", and no edit rights, and signs in with that user [M]. It is the only way
   Salesforce itself enforces it. Advise it; do not require it [D].
2. Our side: the connector declares GET operations only. The one exception is `POST` to create a Bulk query
   job. No operation that writes exists in the connector file, so the promise "we only read" is kept by
   our code, and the screen must say so in those words [D].

The person sees only what their own rights allow: hidden records and fields are missing without an error
[M]. The preview must show the counts and ask for an admin's sign-in [D].

An org can switch off sign-in through `login.salesforce.com`. The vendor says OAuth through it keeps
working [W18]; if it does not, the person picks "Use Custom Domain" on the login page [T8]. So no tenant
setting for the login host is needed [D].

### 3.3 Token rules of 2026: what our code cannot do yet

The vendor tightened this after data thefts through connected apps in 2025 [T9].

| Rule | Date | Mark |
| --- | --- | --- |
| Partner apps used by more than two customer production orgs must have PKCE, refresh token rotation, a 30-day idle limit on refresh tokens, and an IP allowlist for refresh tokens | 11 May 2026 | [W24] |
| A page after enforcement began names the four differently: PKCE, rotation, "Absolute TTL", "IP Binding" | later page | [W25] |
| New installs are refused for any app that has not switched on **and locked** PKCE, rotation, and one proof-of-possession control: an IP allowlist for refresh tokens **or** DPoP | 30 March 2027 | [W26] |
| Locking the controls cannot be undone | now | [W24] |
| Reusing an old, rotated refresh token kills the present refresh token and its access tokens | now | [W21] |
| Refresh token dies after 30 days without use | now | [W21] |

What that means here [D], after reading `packages/server/src/connectors/oauth/flow.ts` and `refresh.ts` [R]:

- **PKCE:** in place [R].
- **Rotation:** a new `refresh_token` in the answer is stored under a lease, so two refreshes do not run at
  once [R]. Still open: if the vendor's answer is lost on the way, the old token is spent and the person
  must sign in again. That is acceptable, but it needs a clear message.
- **IP allowlist:** needs a small fixed set of outgoing addresses for every host that calls the token
  address (the API functions at sign-in, the worker at refresh). This repository's documents name none
  [R]. With the allowlist enforced, sign-in and refresh from any other address fail [W27].
- **DPoP:** each call carries `Authorization: DPoP <token>` and a signed `DPoP` header [W27].
  `readTokenAnswer` refuses every `token_type` but `bearer` [R], and the gate only fills in secrets; it
  does not sign a proof per call. DPoP would be new code in the shared OAuth part, with its own review.
- **`instance_url` and `id` are dropped** by `readTokenAnswer` today [R]. TIMPV4 must carry them out.
- **No `expires_in`:** when a refresh token comes with the answer, one hour is assumed; when a refresh
  answer brings none, the token is taken to have no end and is never renewed ahead [R]. With Salesforce the
  read code must also renew once on a 401.

The cheapest way is a fixed outgoing address [D].

### 3.4 Connected Apps and External Client Apps

| Fact | Mark |
| --- | --- |
| Two kinds of app registration exist: the old Connected App and the new External Client App | [S7] |
| Since Spring '26 new Connected Apps cannot be made by default in any org; only Support can open it. Old ones keep working | [S7] [W28] |
| New integrations should be External Client Apps | [W28] |
| An External Client App is "local" (only for the org it was made in) or "packaged" | [W29] |
| A packaged one must be **installed in the customer's org** (a managed package of the second generation) before anyone can sign in through it | [W29] |
| The consumer key and secret stay with the maker and are never packaged | [W29] |
| Changing scopes later needs a new package version that customers install | [W29] |

So the simple "click, sign in, done" of the other vendors is not possible with a new app: the customer's
admin installs our package first [D].

**The September 2025 limit** concerns Connected Apps that are used without being installed [W30]:

- Ordinary users can no longer sign in to an uninstalled app [T9] [W30].
- The permission "Approve Uninstalled Connected Apps" lets a person do it. The standard System
  Administrator profile has it; copies of that profile may not [W30].
- With "API Access Control" on, only "Use Any API Client" helps [W31]; the vendor has been cutting that
  permission back since December 2025 [W30].
- What the admin does for an old-style app: signs in once, then Setup, "Connected Apps OAuth Usage",
  "Install" on our app, then gives it to the right profiles or permission sets [W30].
- What the admin does for our app of the new kind: opens the install link of our package, installs for
  admins only, sets "admin approved users are pre-authorized" and picks the person [M].

**A way round for one customer** [D]: the customer's admin makes a local External Client App in their own
org and gives us its key and secret. Apps a customer makes for its own use are outside the partner deadline
[W24]. Our connector shape has one client id per vendor from the environment (`clientIdEnv` [R]), so this
needs a per-connection client id; and it does not clear the terms of 6.1 by itself.

### 3.5 Reading records

Base: `https://<host>/services/data/v<version>/`. Send `Authorization: Bearer …` and `Accept:
application/json` [M].

**Version.** Winter '27 is version 68.0 [W32]. Use a fixed one, `v66.0` to `v68.0` [D]. Versions 21 to 30
have been gone since Summer '25 and answer 410; 31 to 40 lose support in Summer '27 and stop in Summer '28;
41 and up are supported [W32] [W33]. The list of versions an org knows is at `/services/data/`, without
sign-in [M].

**One endpoint for every object:** `GET query?q=<SOQL>` [S3]. SOQL is a query text like SQL with named fields.

| Point | Fact | Mark |
| --- | --- | --- |
| Page size | 2,000 by default and at most, 200 at least; header `Sforce-Query-Options: batchSize=1000`; the real size may differ | [W34] |
| Next page | `done` is false and `nextRecordsUrl` holds a path; call it until `done` is true | [W34], field [S8] |
| Life of a cursor | About two days, and only a few per user at a time. Store the last `(SystemModstamp, Id)` to restart, not the cursor | [M], advice [D] |
| Wide rows | A page can come smaller than asked | [W35] |
| `FIELDS(ALL)` | Only with a limit of 200 rows. Build the field list from `describe` | [M] |
| Length of a query | Up to 100,000 characters in SOQL, but an address is limited to about 16,000. Split fields over two queries for wide objects | [M] |
| Deleted and archived rows | `GET queryAll?q=…` also returns rows in the bin (`IsDeleted = true`) and archived tasks and events | path [S8], archived [M] |

| Object | Call (all are `query`) | What matters in one item | Mark |
| --- | --- | --- | --- |
| Accounts | `FROM Account` | fields of 2.4 | [S5] |
| Contacts | `FROM Contact` | `AccountId` for the company | [S5] |
| Leads | `FROM Lead` | `IsConverted`: skip or link through `ConvertedContactId` | [S5] |
| Opportunities | `FROM Opportunity` | `StageName`, `IsWon`, `IsClosed`, `Amount`, `CloseDate`, `AccountId` | [S5] |
| Deal contacts | `FROM OpportunityContactRole` | `OpportunityId`, `ContactId`, `IsPrimary` | [S5] |
| Tasks | `FROM Task`, best with `queryAll` | `TaskSubtype` tells `Task`, `Call`, `Email` [M] | [S5] |
| Events | `FROM Event`, best with `queryAll`; skip `IsChild = true` | `StartDateTime`, `EndDateTime` | [S5] |
| E-mails | `FROM EmailMessage` | `TextBody`, `HtmlBody`, `Incoming`, `MessageDate`, `RelatedToId`; needs Enhanced Email [M] | [S5] |
| Old notes | `FROM Note` | `ParentId`, `Body` | [S5] |
| New notes | `FROM ContentNote`, links through `ContentDocumentLink` | see 3.7 | [W16] |
| Products | `FROM Product2`, `FROM Pricebook2`, `FROM PricebookEntry` | one price per product and price book | [S5] |
| Deal lines | `FROM OpportunityLineItem` | `Quantity`, `UnitPrice`, `TotalPrice` | [S5] |
| Quotes | `FROM Quote`, `FROM QuoteLineItem` | exists only if switched on | [M] |
| Campaigns, cases | `FROM Campaign`, `CampaignMember`, `Case`, `CaseComment` | see 5.3 | [S5] |

**Changed since a time.** Use `WHERE SystemModstamp >= <time> ORDER BY SystemModstamp, Id` [D].
`SystemModstamp` also moves when the system changes a row; `LastModifiedDate` only when a person or an app
does, and it can be set by an earlier import [M]. Times are written like `2026-01-31T09:15:00Z`, without
quotes [M]. Overlap each run by a few minutes [D].

**Deleted since a time**, two ways:
- `GET sobjects/<Object>/deleted?start=…&end=…` gives `deletedRecords` (`id`, `deletedDate`),
  `earliestDateAvailable`, `latestDateCovered` [S3]. It reaches back at most 15 days, at most 600,000 ids [W36].
- `queryAll` with `IsDeleted = true AND SystemModstamp >= …` [M].

Records leave the bin after 15 days (30 with an extension) [W36]. So the gap between two runs must stay
under 14 days, or a full comparison of ids is needed [D]. A merged account or contact is a deleted row with
`MasterRecordId` pointing at the survivor [M].

`GET sobjects/<Object>/updated?start=…&end=…` gives ids only [S3], 30 days back, 600,000 at most [W36]. The
query above is better [D].

**Bulk API 2.0** for large objects: `POST jobs/query` with the SOQL text, then `GET jobs/query/<id>`, then
`GET jobs/query/<id>/results?locator=…&maxRecords=…`; the next locator is in the header `Sforce-Locator`,
`null` at the end [S9]. The answer is CSV; separator and line ending can be chosen [S9]. 10,000 query jobs
and 1 TB of results per 24 hours; results stay 7 days [W37]. No `GROUP BY`, `OFFSET`, `TYPEOF` or `COUNT()`
[W37]. Compound address fields and file bytes cannot be read this way [M]. Ask for it above about 50,000
rows of one object; below that, `query` is simpler [D].

### 3.6 Settings by API

| What | Call | Mark |
| --- | --- | --- |
| All objects | `GET sobjects` : `name`, `label`, `custom`, `queryable` | [M] |
| Fields of an object | `GET sobjects/<Object>/describe` : for each field `name`, `label`, `type`, `length`, `custom`, `calculated`, `nillable`, `referenceTo`, `picklistValues` (`value`, `label`, `active`, `defaultValue`), `restrictedPicklist`, `htmlFormatted`, `scale`; and `recordTypeInfos` | [M], for list values [W38] |
| Language of labels | Labels come in the language of the signed-in person; stored values stay as they are | [W38] |
| Another language | Header `Accept-Language: sv` on describe | [M] |
| Custom fields | Names end in `__c`; `custom` is true. Custom objects end in `__c` too | [M] |
| Choices per record type | `GET ui-api/object-info/<Object>/picklist-values/<recordTypeId>`; the master record type is `012000000000000AAA` | [W38] |
| Stages | `FROM OpportunityStage` : `MasterLabel`, `ApiName`, `IsActive`, `SortOrder`, `IsClosed`, `IsWon`, `DefaultProbability`, `ForecastCategory` | [S5] |
| Pipelines | There is no pipeline object. A "sales process" (`FROM BusinessProcess`, `TableEnumOrId = 'Opportunity'`) picks a subset of the stages; a record type points at it by `BusinessProcessId` (`FROM RecordType`). One record type with its own process is one pipeline in our words | fields [S5], reading [M] |
| Lead statuses | `FROM LeadStatus` : `MasterLabel`, `ApiName`, `IsDefault`, `IsConverted`, `SortOrder` | [S5] |
| Task statuses, priorities | `FROM TaskStatus` (`IsClosed`), `FROM TaskPriority` (`IsHighPriority`) | [S5] |
| Users | `FROM User WHERE UserType = 'Standard'`; `IsActive` | [S5], filter [M] |
| Teams | `FROM Group WHERE Type IN ('Regular','Queue')` with `GroupMember`; `FROM UserRole` for the reporting tree | objects [S5], values [M] |
| Owners | `OwnerId` on each record: a user, or a queue for leads and cases (id begins `00G`) | [S5], queue [M] |
| Tags | Topics: `FROM Topic` (`Name`), `FROM TopicAssignment` (`TopicId`, `EntityId`). Many orgs use a multi-select field instead. Very old orgs have `ContactTag` and the like | [S5], rest [M] |
| Company | `FROM Organization` : `Name`, address, `DefaultLocaleSidKey`, `TimeZoneSidKey`, `LanguageLocaleKey`, `OrganizationType` (the edition), `IsSandbox`, `FiscalYearStartMonth` | [S5] |
| Currencies | `FROM CurrencyType` when several are on; else `DefaultCurrencyIsoCode` of `UserInfo` or `Organization` | [M] |
| E-mail templates | `FROM EmailTemplate` : `Name`, `Subject`, `HtmlValue`, `Body`, `IsActive` | [S5] |

### 3.7 Files

- **Which files:** `FROM ContentDocumentLink`. The query must filter on `Id`, `ContentDocumentId` or
  `LinkedEntityId`; without the permission "Query All Files" (version 59.0 and up) an open query is refused
  [W16]. So ask with batches of record ids in `LinkedEntityId IN (…)` [D].
- **Newest version:** `FROM ContentVersion WHERE ContentDocumentId IN (…) AND IsLatest = true` [S5].
- **Bytes:** `GET sobjects/ContentVersion/<id>/VersionData`, and for old ones
  `GET sobjects/Attachment/<id>/Body`; the answer is the raw bytes, one file per call [W35].
- Never put `VersionData` in a query's field list: the vendor returns one row per call then [W35].
- **Size:** uploads go up to 2 GB for a file [W35], and larger ones exist; check `ContentSize` before fetching
  and skip with a reason above our limit [D].
- `ContentLocation` other than `S` (kept outside Salesforce) has no bytes to fetch [M].
- New notes: `GET sobjects/ContentNote/<id>/Content` [M]; the vendor lists `ContentNote` among the objects with
  such a field [W35]. The answer is HTML: clean it before storing [D].

### 3.8 Limits and errors

| Limit | Value | Mark |
| --- | --- | --- |
| Calls per 24 hours, Enterprise and Professional with API | 100,000 plus 1,000 per Salesforce licence plus bought ones | [W39] |
| Unlimited and Performance | 100,000 plus 5,000 per licence | [M] |
| Developer Edition | 15,000 | [W39] |
| Trial | not found | not found |
| At the same time | 25 calls that last 20 seconds or more (5 in developer and trial orgs); no limit on shorter ones | [W39] |
| Answer when over | HTTP 403 with `REQUEST_LIMIT_EXCEEDED`. Not 429, and no `Retry-After` is known [M] | [W39] |
| How much is left | Header `Sforce-Limit-Info: api-usage=<used>/<all>` on each answer; `GET limits` gives `DailyApiRequests` | header and resource [W39], form [M] |

The count is **shared with everything else the customer runs**. Read the header on every answer and stop
at 50 percent of the day's number, to go on the next day [D]. An error is a JSON list of `{ message,
errorCode }` [M]. Tell 403 apart by its `errorCode`: `REQUEST_LIMIT_EXCEEDED` waits, `API_DISABLED_FOR_ORG`
(the plan has no API [M]) ends with "use the export file". HTTP 401 renews once. `INVALID_FIELD` and
`INVALID_TYPE` mean the person may not see that field or object: drop it, note it, go on [M].

Webhooks: none of the simple kind; changes come by an event stream (Change Data Capture) or by flows a
customer builds. Not needed here [M].

## 4. Settings worth bringing over

| Setting | From | To | Mark |
| --- | --- | --- | --- |
| Stages | `OpportunityStage` in `SortOrder` | options of `deal.stage`; `IsWon` to `won`, closed and not won to `lost` | [S5], target [D] |
| Sales processes and record types | `RecordType`, `BusinessProcess` | the choice field `pipeline` of M10 | [D] |
| Lead statuses | `LeadStatus` | the template's lead has no status field: a new choice field `status` | [D] |
| Custom fields | `describe` | new fields, by the table below | [D] |
| Users and queues | `User`, `Group` | invitations; a queue is not a person, keep its name as text | [D] |
| Tags | `Topic` | options of `contact.tags`; other types have none | [D] |
| Company, currency, time zone, language | `Organization` | company settings | [D] |
| Products and prices | `Product2`, `PricebookEntry` | no home in the CRM template (5.3) | [D] |
| E-mail and quote templates | `EmailTemplate` | list by name only; they hold merge codes of the vendor. Quote PDF templates have no known read call [M] | [D] |

In files (the export) only the values used on records can be seen. Then stages come from the distinct
`StageName` values with their `IsWon` and `IsClosed` columns, in the order of `Probability` [D].

**Field types.** The platform's types are those of `packages/records/src/contract.ts` [R]: `text`,
`longText`, `number`, `money`, `date`, `dateTime`, `boolean`, `choice`, `multiChoice`, `reference`, `user`,
`email`, `phone`, `url`, `multiReference`, `attachment`, `orgUnit`. The vendor's type words are [M]
(the `type` values of `describe`); the pairing is [D].

| Vendor `type` | In Setup | Platform type | Note |
| --- | --- | --- | --- |
| `string` | Text, Auto Number | `text` | `encryptedstring` arrives masked: skip |
| `textarea` | Text Area, Long, Rich | `longText` | `htmlFormatted`: turn HTML into text |
| `int`, `double`, `percent` | Number, Percent | `number` | 25 percent arrives as `25` |
| `currency` | Currency | `money` | minor units; currency from `CurrencyIsoCode` or the org |
| `date` | Date | `date` | |
| `datetime` | Date/Time | `dateTime` | already UTC |
| `time` | Time | `text` | no time type |
| `boolean` | Checkbox | `boolean` | |
| `picklist` | Picklist | `choice` | inactive values can still be on records: add them |
| `multipicklist` | Picklist (Multi-Select) | `multiChoice` | values are joined by `;` |
| `combobox` | | `text` | e.g. the subject of a task |
| `email`, `phone`, `url` | the same | `email`, `phone`, `url` | |
| `reference` | Lookup, Master-Detail | `reference`; to `User`: `user` | two targets in one field (`WhoId`, `WhatId`): split by `referenceTo` or the id's first three characters |
| `address`, `location` | Address, Geolocation | `longText`, `text` | read the parts, not the compound |
| `base64` | File | `attachment` | through 3.7 |
| any with `calculated` | Formula, Roll-Up | plain value of its type | say it no longer calculates; missing in the export |

## 5. Mapping to the CRM template

Keys were read in `templates/crm/objects/*.json` on 21 December 2026 [R]. The source fields are marked in
2.4; the pairing is a proposal [D].

### 5.1 Fields

| Salesforce | Template | Note |
| --- | --- | --- |
| `Account.Name` | `company.name` | required |
| `Account.Website`, `Phone` | `company.website`, `company.phone` | add `https://` when missing |
| none | `company.email` | no standard e-mail on an account |
| `Account.Industry` | `company.industry` | value map 5.2 |
| `Account.NumberOfEmployees` | `company.size` | by range: 1–10 `s1_10`, 11–50 `s11_50`, 51–250 `s51_250`, 251–1000 `s251_1000`, above `s1000_plus`; 0 or empty: nothing |
| `Account.Billing…` parts | `company.address` | joined over lines; Shipping if Billing is empty |
| `Account.OwnerId` | `company.owner` | through the user list |
| `Contact.FirstName`, `LastName` | `contact.first_name`, `contact.last_name` | last name required on both sides |
| `Contact.Email` | `contact.email` | |
| `Contact.Phone`, else `MobilePhone` | `contact.phone` | the other one to a new field |
| `Contact.Title` | `contact.job_title` | |
| `Contact.AccountId` | `contact.company` | |
| `Contact.OwnerId` | `contact.owner` | |
| `Contact.LastActivityDate` | `contact.last_contacted` | a date only; can lie in the future: then skip |
| `TopicAssignment` | `contact.tags` | only `customer`, `partner`, `vip`, `newsletter`, `cold` exist: others become new options |
| `Lead.FirstName` + `LastName` | `lead.name` | one field |
| `Lead.Email`, `Phone` | `lead.email`, `lead.phone` | |
| `Lead.OwnerId` | `lead.assignee` | a queue: empty |
| `Opportunity.Name` | `deal.name` | required |
| `Opportunity.AccountId` | `deal.company` | |
| `OpportunityContactRole` with `IsPrimary`, else the oldest | `deal.contact` | one person only; the rest have no home |
| `Opportunity.Amount` + currency | `deal.amount` | |
| `Opportunity.StageName` | `deal.stage` | required; value map 5.2 |
| `Opportunity.CloseDate` | `deal.expected_close` | |
| `Opportunity.Probability` | `deal.probability` | 0 to 100 |
| `Opportunity.OwnerId`, `Description` | `deal.owner`, `deal.description` | |
| `Task`, subtype `Task` (or empty) | `task` | |
| `Task.Subject`, `ActivityDate`, `IsClosed`, `OwnerId` | `task.title`, `task.due`, `task.done`, `task.assignee` | an empty subject needs a stand-in |
| `Task.Priority` | `task.priority` | High `high`, Normal `medium`, Low `low` (defaults of the vendor [M]) |
| `Task.WhatId` (opportunity), `WhoId` (contact) | `task.deal`, `task.contact` | the template's task has no company and no text field |
| `Task`, subtype `Call` | `interaction` with `kind` `call` | `CallType` Inbound or Outbound to `direction`; `ActivityDate` or `CreatedDate` to `happened_at`; duration gives `ends_at` |
| `Task`, subtype `Email`, or `EmailMessage` | `interaction` with `kind` `email` | take one of the two: `EmailMessage.ActivityId` names its task |
| `Event` | `interaction` with `kind` `meeting` | `StartDateTime`, `EndDateTime` to `happened_at`, `ends_at` |
| `Subject`, `Description` (or `TextBody`) | `interaction.subject`, `interaction.body` | subject required |
| `WhatId`, `WhoId`, `AccountId` | `interaction.company`, `.contact`, `.deal` | |
| `Note.Title` + `Body`, `ContentNote` | `note.body` | title as the first line |
| `Note.OwnerId`, `ParentId` | `note.author`, `note.company` / `.contact` / `.deal` | |
| `Quote.QuoteNumber` | `quote.number` | the template numbers by itself: check that a given number is accepted |
| `Quote.OpportunityId`, `AccountId`, `ContactId` | `quote.deal`, `quote.company`, `quote.contact` | |
| `Quote.Status` | `quote.status` | value map 5.2 |
| `Quote.CreatedDate`, `ExpirationDate`, `Description` | `quote.issued_on`, `quote.valid_until`, `quote.notes` | set `issued_on` always, or the default gives today |
| `Quote.GrandTotal` | none | `quote.total` is computed from the lines; compare in the report. Tax and shipping make it differ |
| `QuoteLineItem` | `quote_line` | `QuoteId` to `quote`, `SortOrder` or `LineNumber` to `position`, product name to `product`, `Description` to `description`, `Quantity` to `quantity`, `UnitPrice` to `unit_price`, `Discount` to `discount_pct`; `amount` is computed |

**Leads need a choice** [D]. The template's `lead` is an inbox person: it has only `name`, `email`, `phone`,
`channels`, `last_message_at`, `last_message_preview`, `last_channel`, `assignee` [R]. It has no company, status,
source or notes. A Salesforce lead has all four. Proposal: `lead`, with new fields `company_name`, `status`,
`source` and `description` made by the import. Skip rows with `IsConverted` true, because their contact comes
by itself. The three `last_…` fields and `channels` stay empty.

### 5.2 Choice values

All vendor values can be changed by the customer, so map by the flags first and by text second [D].

| Default stage (all [M] except the first five, also in [T10]) | `deal.stage` |
| --- | --- |
| Prospecting | `lead` |
| Qualification, Needs Analysis | `qualified` |
| Value Proposition, Id. Decision Makers, Perception Analysis | `qualified` |
| Proposal/Price Quote | `proposal` |
| Negotiation/Review | `negotiation` |
| Closed Won, or any with `IsWon` | `won` |
| Closed Lost, or any with `IsClosed` and not `IsWon` | `lost` |

In an empty workspace it is better to bring the customer's own stages as new options, and to map only won and
lost [D].

| Lead status | Goes to | Mark |
| --- | --- | --- |
| Open - Not Contacted, Working - Contacted, Closed - Converted, Closed - Not Converted (or Open, Contacted, Qualified, Unqualified in an older list) | the options of the new field `lead.status`, under the customer's own labels | first set [M], second [W40] |

| Quote status | `quote.status` |
| --- | --- |
| Draft, Needs Review, In Review, Approved | `draft` |
| Presented | `sent` |
| Accepted | `accepted` |
| Rejected, Denied | `declined` |
| any open one whose expiry has passed | `expired` |

Quote values: [W15]. "Rejected" can mean refused by the customer's own manager, not by the buyer [M].

Industry (vendor values from memory [M]): Technology, Electronics, Telecommunications to `technology`; Banking, Finance, Insurance to `finance`; Healthcare, Biotechnology to
`healthcare`; Retail to `retail`; Manufacturing, Machinery, Chemicals, Apparel to `manufacturing`; Education to
`education`; all else to `other`, or new options [D].

### 5.3 What has no home in the CRM template

Products and price lists; product lines on deals; campaigns and their members; cases and comments; further
contact roles; account parents; person accounts (make them `contact` without a company); field history;
Chatter posts; opt-out flags. **The opt-out flags (`HasOptedOutOfEmail`, `DoNotCall`) must not be lost
silently:** bring them as yes/no fields, always [D]. Files attach to the imported record (TIMPF). Custom
objects become new record types only if the customer ticks them [D].

## 6. What the owner must do before a live test

### 6.1 The terms: a real restriction

Seen in searches only. **Nobody has read the contract for this file.** The page is the "Salesforce APIs
License and Terms of Service", last updated 20 July 2026 [W41]. According to the searches:

- One may not use the APIs to build a product that "substantially replicates the core functionality of, or
  provides a substitute for" a Salesforce service [W41]. We are a CRM [D].
- An app whose main purpose is to move users off Salesforce is forbidden, **except a migration done at a
  specific customer's documented request** [W41] [T11]. A first search returned this as the content of the
  vendor's page; a second search did not find the clause; a third-party summary says the same [T11].
- Commercial use needs membership of the ISV Partner Program; use for one single customer is outside
  "commercial use" [W41] [W42]. The customer's own OAuth consent does not replace this [T12].
- We must have the customer's explicit permission for the data, stay within it, take as little as needed,
  and offer a way to withdraw and to delete [W41].
- Use "for competitive analysis" is forbidden, as is going round usage limits [W41].
- The vendor may cut off an app [W41]. Changes hold 30 days after posting [W41].
- The main contract, last updated 15 October 2026, keeps **direct competitors** out of the service without
  the vendor's written consent [T11]. That can touch even our own developer account [D].
- Automated use by AI agents has rules of its own ("Agent Integration Protocols") [W41]. Our read job is not an agent;
  the AI steps work on our copy [D].
- In 2025 the vendor raised the fees some data-connector companies pay, and restricted the storing of Slack data by
  others [T13] [T14]. Not aimed at us, but it shows the direction [D].

**The road by files does not touch the API**, and the customer uses the vendor's own export function on
their own data. It is therefore the safe road; a lawyer should still confirm it [D].

Owner work: have a lawyer read these terms, the main contract and the partner agreement, with one question:
"May a competing CRM, as a partner or not, read a customer's data at that customer's written request?" Then
keep that written request with each intake project [D]. Until the answer is yes, TIMPV4 should not start
the Salesforce connector [D].

### 6.2 Registration, review, cost

| Step | Fact | Mark |
| --- | --- | --- |
| Developer account | Developer Edition is free and has the API | free [M], API [W22] |
| Partner programme | Joining costs nothing; it has an agreement (version of 16 June 2026) | [W42] [W43] |
| Registering the app | An External Client App, packaged, in a managed package; needs a namespace and a "Dev Hub" org | [W29], last part [M] |
| Controls | PKCE, rotation, and IP allowlist or DPoP on and locked | [W26] |
| Security review | Needed for a listing. 999 USD per attempt for a paid app [W44]; no fee for a free one [W44]. Weeks to months [M] | as shown |
| Share of income | 15 percent, or a yearly fee, for paid apps sold through the marketplace (AppExchange, now AgentExchange) | [W43] |
| Is a listing needed? | A package can be installed by link without a listing, after a warning. Whether partner apps may stay unlisted under the 2026 rules was not found | [M], not found |

### 6.3 Plans without an API

| Plan | API | Mark |
| --- | --- | --- |
| Enterprise, Unlimited, Performance, Developer | yes | [W22] |
| Professional | only with the bought "Web Services API" | [W22] |
| Pro Suite | add-on, 25 USD per user and month | [W23] |
| Starter Suite | appears not to be possible | [W23] by omission |
| Free Suite | not found; expect no | not found |
| Essentials, Group (old) | no | [W22] |

Whether a partner's reviewed app may use the API on plans without it was possible in the past through a
special token for some of them [M]. Not something to count on.

### 6.4 Test account

A Developer Edition org comes with a few made-up accounts, contacts, leads and deals [M]. Add by hand:
Quotes switched on; two record types with two sales processes; one custom field of each type; two currencies;
a queue that owns a lead; a new note, an old note, an old attachment and a file; a converted lead; a merged
account; a deleted contact; a user with Swedish as language. Then take: a full Data Export with files, a report
in Swedish as `.csv` and `.xlsx`, and `describe` of each object in English and Swedish [D].

**That one export answers most of what is [M] in section 2.** It needs no partner status, only the owner's
agreement that we may hold a developer account (6.1) [D].

## 7. Official SDK and descriptions

| Name | Where | Licence | Version | Use | Mark |
| --- | --- | --- | --- | --- | --- |
| `@salesforce/core` | npm; `forcedotcom/sfdx-core` | Apache-2.0 | 9.8.3 (16 December 2026) | The vendor's own. Host lists, OAuth, DPoP | [S1] [S2] [S10] |
| `jsforce` | npm; `jsforce/jsforce` | MIT | 3.13.4 (22 November 2026) | Not the vendor's product. Shapes: `standard-schema.ts`, `oauth2.ts`, `query.ts`, `api/bulk2.ts` | [S3] to [S5], [S8] to [S11] |
| `@jsforce/jsforce-node` | npm | MIT | 3.13.4 | The Node-only edition | [S10] |
| `simple-salesforce` | PyPI | Apache-2.0, small part MIT | 1.12.11 | Not the vendor's product. Error codes by status | [S12] |
| Postman collection "Salesforce APIs" | `forcedotcom/postman-salesforce-apis` | CC0 1.0 (**not on the allowed list of `CLAUDE.md`**: look, do not copy) | | More than 250 requests; says itself it is not supported | [S13] |
| Data Loader | `forcedotcom/dataloader` | licence not checked | | CSV behaviour | [S6] |
| `sf-skills` | `forcedotcom/sf-skills` | licence not checked | | The vendor's notes on app registration | [S7] |

An official OpenAPI file for the standard REST API was not found. The vendor has had a beta that generates
one per org for its objects [M]. No package makes our calls (M13); they are for reading shapes.

## 8. Sources

All dates: 21 December 2026.

### 8.1 Read at source

| No. | Address |
| --- | --- |
| S1 | https://raw.githubusercontent.com/forcedotcom/sfdx-core/main/src/util/sfdcUrl.ts |
| S2 | https://raw.githubusercontent.com/forcedotcom/sfdx-core/main/src/org/authInfo.ts (parts on `instance_url`, scopes, DPoP); licence: `LICENSE.txt` of the same repository |
| S3 | https://raw.githubusercontent.com/jsforce/jsforce/main/src/connection.ts, `src/types/common.ts`, `src/http-api.ts` (parts) |
| S4 | https://raw.githubusercontent.com/jsforce/jsforce/main/src/oauth2.ts |
| S5 | https://raw.githubusercontent.com/jsforce/jsforce/main/src/types/standard-schema.ts (field lists of the objects named). `Quote`, `QuoteLineItem`, `ContentNote`, `CurrencyType`, `AccountContactRelation` and the tag objects are not in it |
| S6 | https://raw.githubusercontent.com/forcedotcom/dataloader/master/src/main/java/com/salesforce/dataloader/config/AppConfig.java and `README.md` |
| S7 | https://raw.githubusercontent.com/forcedotcom/sf-skills/main/skills/integration-connectivity-connected-app-configure/SKILL.md |
| S8 | https://raw.githubusercontent.com/jsforce/jsforce/main/src/query.ts (parts) |
| S9 | https://raw.githubusercontent.com/jsforce/jsforce/main/src/api/bulk2.ts (parts) |
| S10 | https://registry.npmjs.org/ entries of `jsforce`, `@jsforce/jsforce-node`, `@salesforce/core` |
| S11 | https://raw.githubusercontent.com/jsforce/jsforce/main/LICENSE |
| S12 | https://raw.githubusercontent.com/simple-salesforce/simple-salesforce/master/LICENSE.txt, `simple_salesforce/login.py`, `simple_salesforce/util.py`; https://pypi.org/pypi/simple-salesforce/json |
| S13 | https://raw.githubusercontent.com/forcedotcom/postman-salesforce-apis/master/README.md and `LICENSE` |

### 8.2 Salesforce pages seen in search results only (not opened)

`help:` stands for `https://help.salesforce.com/s/articleView?id=`, `dev:` for
`https://developer.salesforce.com/docs/`.

| No. | Page |
| --- | --- |
| W1 | Export Backup Data from Salesforce, help:sf.admin_exportdata.htm |
| W2 | The same page, with Data Export FAQ help:000383962 and Trailhead `lex_implementation_data_export` |
| W3 | Salesforce Data Export FAQ, help:000319973 |
| W4 | Export a Report, help:analytics.reports_export.htm |
| W5 | Long and Rich Text Area Fields Are Truncated on Export, help:000354291 |
| W6 | Export Content Documents or Files using Data Loader, help:000381137 |
| W7 | Lead Fields, help:sf.leads_fields.htm; object reference of Lead |
| W8 | Supported Languages, help:xcloud.faq_getstart_what_languages_does.htm |
| W9 | login(), dev:platform/api/guide/sforce-api-calls-login.html |
| W10 | My Domain URL Format Changes with Enhanced Domains, help:xcloud.domain_name_url_format_changes_enable_enhanced.htm; Considerations for Enhanced Domains, help:sf.domain_name_enhanced_considerations.htm |
| W11 | MyDomainSettings, dev:platform/api-metadata/references/meta-types/metadata-mydomainsettings.html; Call Salesforce URLs Within a Package, dev:atlas.en-us.pkg2_dev.meta/pkg2_dev/packaging_instanceless_url.htm |
| W12 | Choose a My Domain Name and What Determines Your URL Formats, in the Identity Implementation Guide (developer.salesforce.com) |
| W13 | MyDomainSettings, version 234.0 (an older page) |
| W14 | Prepare for the End of Redirections for Non-Enhanced Domains, help:xcloud.domain_name_redirections_non_enhanced.htm; Enhanced Domains Timeline, help:xcloud.domain_name_enhanced_timeline.htm |
| W15 | Quotes Fields, help:sf.quotes_fields.htm; Quote in the object reference and field reference |
| W16 | ContentDocumentLink and ContentNote, dev:platform/object-reference/references/standard-objects/ |
| W17 | Use Agentforce Vibes with Government Cloud Orgs, dev:platform/agentforcevibes/guide/afv-government-cloud.html |
| W18 | Set the My Domain Login Policy, help:domain_name_setting_login_policy.htm; My Domain Considerations, help:sf.domain_name_considerations.htm |
| W19 | OAuth 2.0 Web Server Flow, help:sf.remoteaccess_oauth_web_server_flow.htm; Client Credentials Flow, help:xcloud.remoteaccess_oauth_client_credentials_flow.htm; Government Cloud login tips, help:000386092 |
| W20 | Scope Parameter Values, dev:platform/mobile-sdk/guide/oauth-scope-parameter-values.html; Enable OAuth Settings for API Integration, help:xcloud.connected_app_create_api_integration.htm |
| W21 | OAuth 2.0 Refresh Token Flow, help:xcloud.remoteaccess_oauth_refresh_token_flow.htm; Refresh Token Idle TTL Is Limited to 30 Days, help:005461275 |
| W22 | Salesforce editions with API access, help:000385436 |
| W23 | https://www.salesforce.com/small-business/pricing/ ; add-on price list `all-add-ons.pdf`; https://www.salesforce.com/platform/pricing-add-ons/ (undated; may be years old) |
| W24 | Connected Apps & ECA Security Controls, Partner App FAQs, help:005387798 |
| W25 | Post-Enforcement Guidance for Partners, help:005388177 |
| W26 | Security Change: PKCE, Refresh Token Rotation, and Proof-of-Possession, help:005466577 |
| W27 | Authorization Through External Client Apps, dev:platform/api-rest/guide/intro-oauth-and-connected-apps.html; Configure the External Client App OAuth Settings, help:xcloud.configure_external_client_app_oauth_settings.htm |
| W28 | Creation of New Connected Apps Is Disabled by Default, help:release-notes.rn_security_identity_connected_app_creation_disabled.htm; help:005228017 |
| W29 | External Client Apps, help:xcloud.external_client_apps.htm; Package an External Client App, help:sf.configure_packageable_external_client_apps.htm; a blog post on inbound governance at www.salesforce.com |
| W30 | Prepare for Connected App Usage Restrictions Change, help:005132365; release note rn_security_connected_app_restrictions; help:005388257; help:005228838 |
| W31 | https://admin.salesforce.com/blog/2025/get-ready-for-changes-to-connected-app-usage-restrictions |
| W32 | API End-of-Life Policy, dev:platform/api-rest/guide/api-rest-eol.html and the same page in other guides |
| W33 | API Versions 31.0 through 40.0 Retirement, help:005321531 |
| W34 | Query Options Header, dev:platform/api-rest/guide/headers-queryoptions.html; Query, resources-query.html |
| W35 | sObject Blob Get, dev:atlas.en-us.api_rest.meta/api_rest/resources_sobject_blob_retrieve.htm; help:000385709; help:001116297 |
| W36 | sObject Get Deleted and Get Updated, dev:platform/api-rest/guide/; Extended Recycle Bin, help:000387160 |
| W37 | Bulk API and Bulk API 2.0 Limits, dev:platform/salesforce-app-limits-cheatsheet/guide/salesforce-app-limits-platform-bulkapi.html |
| W38 | getPicklistValues, dev:platform/lwc/guide/reference-wire-adapters-picklist-values.html; User Interface API |
| W39 | API Request Limits and Allocations, dev:platform/salesforce-app-limits-cheatsheet/guide/salesforce-app-limits-platform-api.html; https://developer.salesforce.com/blogs/2024/11/api-limits-and-monitoring-your-api-usage |
| W40 | Default standard picklist values (Classic), https://help.salesforce.com/HTViewSolution?id=000004221 |
| W41 | Salesforce APIs License and Terms of Service, https://www.salesforce.com/company/legal/sfdc-api-terms-of-service/ ; Agent Integration Protocols, https://developer.salesforce.com/salesforce-agent-integration-protocols |
| W42 | The API terms again (section 3.2 of them, as the search gave it); Partner Program Agreement of 16 June 2026 and Partner Program Policies (PDF, www.salesforce.com) |
| W43 | Partner Program FAQ: AgentExchange ISV, help:000394757; ISV Track overview, effective April 2026 (PDF) |
| W44 | Security review pages of the ISVforce Guide; Trailhead `isv_security_review_submit` (undated) |

### 8.3 Pages of others, seen in search results only (not opened)

| No. | Page |
| --- | --- |
| T1 | A customization handbook on oreilly.com, chapter "Data Export Service" (old) |
| T2 | xappex.com and odaseva.com on Winter '26 export limits; a community thread on trailhead.salesforce.com |
| T3 | Community posts on trailhead.salesforce.com about files in the export (users, not the vendor) |
| T4 | docs.24flow.eu, Scheduled Export of Data |
| T5 | aptivussolutions.com, backup options; clonepartner.com |
| T6 | automationchampion.com, Export Reports Without Footers (2014) |
| T7 | saasguru.co, salesforcetime.com and others on enhanced domains |
| T8 | testautomationu.applitools.com, chapter on signing in |
| T9 | salesforceben.com, on connected app hardening |
| T10 | A community post with the default stages (address not kept by the search) |
| T11 | clause.watch and a similar contract-watching site, on the vendor's contracts |
| T12 | sliick.com, on the API terms and software companies (July 2026) |
| T13 | salesforceben.com, on the dispute about connector fees |
| T14 | salesforceben.com, on rivals and Slack data |

### 8.4 Could not be reached

`help.salesforce.com`, `developer.salesforce.com` and `resources.docs.salesforce.com`: one page or PDF of each
was tried (Export Backup Data; the API limits page; the REST API guide). Each failed the same way: the host is outside the network
settings of the session. No further pages there, and no page on `www.salesforce.com`, were tried after that.
To finish the check, allow those four hosts and read first: W41 (terms), W26 and W24 (token rules), W1
(export), W11 and W12 (host names), W22 (editions).

### 8.5 Not found, for the builder to check

- Real headers, date form, yes/no form, separator and zip names of a Data Export (6.4).
- Report header language, footer rows and separator with a Swedish locale.
- The host form of Free Suite and trial orgs, and the sign-in host of Government Cloud.
- Whether reading a file ever redirects to another host.
- Whether an unlisted package is allowed for partners in 2026, and the security review fee of 2026.
- API access on Free and Starter Suite.
- An official list of Swedish labels.
