STATUS: DONE

# TIMPPS06 · The profiles of Salesforce and Zoho CRM

New: `templates/crm/intake/profiles/salesforce.json` (6 tables with records, 6 left out: users, cases, events, campaigns, campaign members, quotes), `profiles/zoho-crm.json` (6 with records, 6 left out: calls, meetings, quotes, products, vendors, campaigns); sections `## salesforce` and `## zoho-crm` in `templates/crm/intake/README.md`; four lines in `docs/DECISIONS.md`. No code, test or fixture changed.

## Done when

**`pnpm verify` exits 0.** Run in the background after the last change of profiles, README and DECISIONS; the last line of `.tmp/timpp-verify.log` is `exit 0`.

Verify: exit 0
Verify time: 1590 s

**`pnpm exec tsx autobuild/steps/timpp-noted.ts profiles salesforce zoho-crm` exits 0.** Output of the run with all four systems: `profiles hubspot pipedrive salesforce zoho-crm: every noted column is there`.

**`crm-profiles.test.ts` and `crm-exports-run.test.ts` pass unchanged.** The step's first check (vitest run of both with its counted titles) exits 0: `Tests 110 passed (110)`, `110 tests, every label counted`. Among them `static:`, `owner:`, `readme:`, `named:`, `apart:`, `subset:`, `recognise:`, `columns:`, `none:`, `1a recognised:`, `1a rows:`, `1a columns:`, `1a plan:`, `left out:` and `1a read:` for `salesforce` and `zoho-crm`, and the exports before. The step's checks 2 to 4 (noted columns, types, profile files) exit 0 too.

**At most three rounds of repair.** None was needed for the profiles' content: the first run failed only because the generator had named the opportunities table `deals`; after that one rename all 110 tests passed.

KIMP1a: (`pnpm exec tsx tools/kpi/crm-exports.ts --print`)

    salesforce: recognised 100 % (9 of 9), wrong 0, rows 100 % (259 of 259), columns 97.7 % (128 of 131): met
    zoho-crm: recognised 100 % (7 of 7), wrong 0, rows 100 % (256 of 256), columns 100 % (131 of 131): met

The three wrong columns of Salesforce are one row and one cause, see below. The figures say that the profiles agree with our own invented files, whose headers come from the same notes and memory; they do not show that a real export is recognised.

Limits:

- `salesforce`: no row marked; missing required 11 rows (name 5, last_name 2, stage 1, title 2, body 1). Named in the README: mixed-ids, split-parent, missing-required, row-filter, currency.
- `zoho-crm`: no row marked; missing required 11 rows (name 5, last_name 2, stage 1, title 2, body 1). Named in the README: mixed-ids, split-parent, missing-required, currency.

## Fault in our own code

`packages/intake/src/profile-plan.ts`, `combined`/`answer` (a choice decided by further columns, rule B7).

- Input: Salesforce `Opportunity`, a row with `StageName` empty, `IsWon` = `0`, `IsClosed` = `0` (the profile's override has words for `1` and `true` only).
- Answer: the combined key `0 | 0` gets no entry in the map and `other` is `error`, so the row carries the issue `unknown_option` on `stage`.
- Expected: no value and no issue, as for any empty cell (TIMPP-DETAILS E, "blank or missing cell").

It makes `StageName`, `IsWon` and `IsClosed` count as wrong columns (97.7 %, target 95 %), so no check fails. The same would happen to any open sale without a stage under an override. No profile can avoid it without giving `0` a stage, which would be wrong. For the reviewer: a fix with a case in `profile-plan.test.ts`.

Fixture findings: none.

Deviations:

- The brief says the name column beside an `.id` column is `duplicate` in the README. Where the profile reads it as the second choice (`Account Name`, `Parent Account`, `Related To`), its row lists the fields and says "a duplicate, read only when the id column is missing": the `readme:` test allows `none: duplicate` only for a column no field reads.
- The profiles and README sections were written by a throwaway script from `timpp-noted.json`; the script is not part of the change.

Use of existing code (rule 14): nothing generic was built (profiles are product data), so nothing was searched.

UI deferred (rule 16): none.

Skipped: none. No live check belongs to this step.

## Column names

No real export file was available. A name marked [M] in the notes is from a third party or from memory there; every Zoho header of the notes is marked [M]. The headers that only recognise the tables left out are these: Salesforce `Username`, `IsActive`, `CaseNumber`, `StartDateTime`, `EndDateTime` follow the API as the fixtures write it, and `NumberOfLeads`, `NumberOfContacts`, `CampaignId`, `HasResponded`, `QuoteNumber`, `OpportunityId` are from memory; Zoho `Call Start Time`, `Call Type`, `From`, `To`, `Host`, `Quote Number`, `Quote Stage`, `Product Name`, `Product Code`, `Vendor Name`, `Campaign Name` are in `zoho-crm.md` 2.4, and `Vendor Owner.id`, `Campaign Owner.id` follow its pattern from memory.

| Table | Column | From the notes (section) | From memory |
| --- | --- | --- | --- |
| salesforce accounts | `Id` | `Id`: `salesforce.md` 2.4 |  |
| salesforce accounts | `Name` | `Name`: `salesforce.md` 2.4 |  |
| salesforce accounts | `Type` | `Type`: `salesforce.md` 2.4 |  |
| salesforce accounts | `ParentId` | `ParentId`: `salesforce.md` 2.4 |  |
| salesforce accounts | `Industry` | `Industry`: `salesforce.md` 2.4 |  |
| salesforce accounts | `Phone` | `Phone`: `salesforce.md` 2.4 |  |
| salesforce accounts | `Fax` | `Fax`: `salesforce.md` 2.4 |  |
| salesforce accounts | `Website` | `Website`: `salesforce.md` 2.4 |  |
| salesforce accounts | `BillingStreet` | `BillingStreet`: `salesforce.md` 2.4 |  |
| salesforce accounts | `BillingCity` | `BillingCity`: `salesforce.md` 2.4 |  |
| salesforce accounts | `BillingState` | `BillingState`: `salesforce.md` 2.4 |  |
| salesforce accounts | `BillingPostalCode` | `BillingPostalCode`: `salesforce.md` 2.4 |  |
| salesforce accounts | `BillingCountry` | `BillingCountry`: `salesforce.md` 2.4 |  |
| salesforce accounts | `BillingStateCode` | `BillingStateCode`: `salesforce.md` 2.4 |  |
| salesforce accounts | `BillingCountryCode` | `BillingCountryCode`: `salesforce.md` 2.4 |  |
| salesforce accounts | `ShippingStreet` | `ShippingStreet`: `salesforce.md` 2.4 |  |
| salesforce accounts | `ShippingCity` | `ShippingCity`: `salesforce.md` 2.4 |  |
| salesforce accounts | `ShippingState` | `ShippingState`: `salesforce.md` 2.4 |  |
| salesforce accounts | `ShippingPostalCode` | `ShippingPostalCode`: `salesforce.md` 2.4 |  |
| salesforce accounts | `ShippingCountry` | `ShippingCountry`: `salesforce.md` 2.4 |  |
| salesforce accounts | `ShippingStateCode` | `ShippingStateCode`: `salesforce.md` 2.4 |  |
| salesforce accounts | `ShippingCountryCode` | `ShippingCountryCode`: `salesforce.md` 2.4 |  |
| salesforce accounts | `AnnualRevenue` | `AnnualRevenue`: `salesforce.md` 2.4 |  |
| salesforce accounts | `CurrencyIsoCode` | `CurrencyIsoCode`: `salesforce.md` 2.4 | `Currency`, `Currency code`, `Currency ISO code` |
| salesforce accounts | `NumberOfEmployees` | `NumberOfEmployees`: `salesforce.md` 2.4 |  |
| salesforce accounts | `Description` | `Description`: `salesforce.md` 2.4 |  |
| salesforce accounts | `AccountSource` | `AccountSource`: `salesforce.md` 2.4 |  |
| salesforce accounts | `SicDesc` | `SicDesc`: `salesforce.md` 2.4 |  |
| salesforce accounts | `OwnerId` | `OwnerId`: `salesforce.md` 2.4 |  |
| salesforce accounts | `CreatedDate` | `CreatedDate`: `salesforce.md` 2.4 |  |
| salesforce accounts | `CreatedById` | `CreatedById`: `salesforce.md` 2.4 |  |
| salesforce accounts | `LastModifiedDate` | `LastModifiedDate`: `salesforce.md` 2.4 |  |
| salesforce accounts | `LastModifiedById` | `LastModifiedById`: `salesforce.md` 2.4 |  |
| salesforce accounts | `SystemModstamp` | `SystemModstamp`: `salesforce.md` 2.4 |  |
| salesforce accounts | `IsDeleted` | `IsDeleted`: `salesforce.md` 2.4 |  |
| salesforce accounts | `LastActivityDate` | `LastActivityDate`: `salesforce.md` 2.4 |  |
| salesforce accounts | `RecordTypeId` | `RecordTypeId`: `salesforce.md` 2.4 |  |
| salesforce accounts | `MasterRecordId` | `MasterRecordId`: `salesforce.md` 2.4 |  |
| salesforce accounts | `Jigsaw` | `Jigsaw`: `salesforce.md` 2.4 |  |
| salesforce accounts | `IsPersonAccount` | `IsPersonAccount`: `salesforce.md` 2.4 |  |
| salesforce accounts | `PersonEmail` | `PersonEmail`: `salesforce.md` 2.4 |  |
| salesforce accounts | `FirstName` | `FirstName`: `salesforce.md` 2.4 |  |
| salesforce accounts | `LastName` | `LastName`: `salesforce.md` 2.4 |  |
| salesforce contacts | `Id` | `Id`: `salesforce.md` 2.4 |  |
| salesforce contacts | `AccountId` | `AccountId`: `salesforce.md` 2.4 |  |
| salesforce contacts | `Salutation` | `Salutation`: `salesforce.md` 2.4 |  |
| salesforce contacts | `FirstName` | `FirstName`: `salesforce.md` 2.4 |  |
| salesforce contacts | `LastName` | `LastName`: `salesforce.md` 2.4 |  |
| salesforce contacts | `Name` | `Name`: `salesforce.md` 2.4 |  |
| salesforce contacts | `Email` | `Email`: `salesforce.md` 2.4 |  |
| salesforce contacts | `Phone` | `Phone`: `salesforce.md` 2.4 |  |
| salesforce contacts | `MobilePhone` | `MobilePhone`: `salesforce.md` 2.4 |  |
| salesforce contacts | `HomePhone` | `HomePhone`: `salesforce.md` 2.4 |  |
| salesforce contacts | `OtherPhone` | `OtherPhone`: `salesforce.md` 2.4 |  |
| salesforce contacts | `Fax` | `Fax`: `salesforce.md` 2.4 |  |
| salesforce contacts | `Title` | `Title`: `salesforce.md` 2.4 |  |
| salesforce contacts | `Department` | `Department`: `salesforce.md` 2.4 |  |
| salesforce contacts | `ReportsToId` | `ReportsToId`: `salesforce.md` 2.4 |  |
| salesforce contacts | `AssistantName` | `AssistantName`: `salesforce.md` 2.4 |  |
| salesforce contacts | `AssistantPhone` | `AssistantPhone`: `salesforce.md` 2.4 |  |
| salesforce contacts | `Birthdate` | `Birthdate`: `salesforce.md` 2.4 |  |
| salesforce contacts | `LeadSource` | `LeadSource`: `salesforce.md` 2.4 |  |
| salesforce contacts | `Description` | `Description`: `salesforce.md` 2.4 |  |
| salesforce contacts | `MailingStreet` | `MailingStreet`: `salesforce.md` 2.4 |  |
| salesforce contacts | `MailingCity` | `MailingCity`: `salesforce.md` 2.4 |  |
| salesforce contacts | `MailingState` | `MailingState`: `salesforce.md` 2.4 |  |
| salesforce contacts | `MailingPostalCode` | `MailingPostalCode`: `salesforce.md` 2.4 |  |
| salesforce contacts | `MailingCountry` | `MailingCountry`: `salesforce.md` 2.4 |  |
| salesforce contacts | `MailingStateCode` | `MailingStateCode`: `salesforce.md` 2.4 |  |
| salesforce contacts | `MailingCountryCode` | `MailingCountryCode`: `salesforce.md` 2.4 |  |
| salesforce contacts | `OtherStreet` | `OtherStreet`: `salesforce.md` 2.4 |  |
| salesforce contacts | `OtherCity` | `OtherCity`: `salesforce.md` 2.4 |  |
| salesforce contacts | `OtherState` | `OtherState`: `salesforce.md` 2.4 |  |
| salesforce contacts | `OtherPostalCode` | `OtherPostalCode`: `salesforce.md` 2.4 |  |
| salesforce contacts | `OtherCountry` | `OtherCountry`: `salesforce.md` 2.4 |  |
| salesforce contacts | `OtherStateCode` | `OtherStateCode`: `salesforce.md` 2.4 |  |
| salesforce contacts | `OtherCountryCode` | `OtherCountryCode`: `salesforce.md` 2.4 |  |
| salesforce contacts | `HasOptedOutOfEmail` | `HasOptedOutOfEmail`: `salesforce.md` 2.4 |  |
| salesforce contacts | `HasOptedOutOfFax` | `HasOptedOutOfFax`: `salesforce.md` 2.4 |  |
| salesforce contacts | `DoNotCall` | `DoNotCall`: `salesforce.md` 2.4 |  |
| salesforce contacts | `IsEmailBounced` | `IsEmailBounced`: `salesforce.md` 2.4 |  |
| salesforce contacts | `EmailBouncedReason` | `EmailBouncedReason`: `salesforce.md` 2.4 |  |
| salesforce contacts | `EmailBouncedDate` | `EmailBouncedDate`: `salesforce.md` 2.4 |  |
| salesforce contacts | `IndividualId` | `IndividualId`: `salesforce.md` 2.4 |  |
| salesforce contacts | `OwnerId` | `OwnerId`: `salesforce.md` 2.4 |  |
| salesforce contacts | `CreatedDate` | `CreatedDate`: `salesforce.md` 2.4 |  |
| salesforce contacts | `CreatedById` | `CreatedById`: `salesforce.md` 2.4 |  |
| salesforce contacts | `LastModifiedDate` | `LastModifiedDate`: `salesforce.md` 2.4 |  |
| salesforce contacts | `LastModifiedById` | `LastModifiedById`: `salesforce.md` 2.4 |  |
| salesforce contacts | `SystemModstamp` | `SystemModstamp`: `salesforce.md` 2.4 |  |
| salesforce contacts | `IsDeleted` | `IsDeleted`: `salesforce.md` 2.4 |  |
| salesforce contacts | `LastActivityDate` | `LastActivityDate`: `salesforce.md` 2.4 |  |
| salesforce contacts | `RecordTypeId` | `RecordTypeId`: `salesforce.md` 2.4 |  |
| salesforce contacts | `MasterRecordId` | `MasterRecordId`: `salesforce.md` 2.4 |  |
| salesforce contacts | `Jigsaw` | `Jigsaw`: `salesforce.md` 2.4 |  |
| salesforce contacts | `CurrencyIsoCode` | `CurrencyIsoCode`: `salesforce.md` 2.4 |  |
| salesforce leads | `Id` | `Id`: `salesforce.md` 2.4 |  |
| salesforce leads | `Salutation` | `Salutation`: `salesforce.md` 2.4 |  |
| salesforce leads | `FirstName` | `FirstName`: `salesforce.md` 2.4 |  |
| salesforce leads | `LastName` | `LastName`: `salesforce.md` 2.4 |  |
| salesforce leads | `Name` | `Name`: `salesforce.md` 2.4 |  |
| salesforce leads | `Title` | `Title`: `salesforce.md` 2.4 |  |
| salesforce leads | `Company` | `Company`: `salesforce.md` 2.4 |  |
| salesforce leads | `Street` | `Street`: `salesforce.md` 2.4 |  |
| salesforce leads | `City` | `City`: `salesforce.md` 2.4 |  |
| salesforce leads | `State` | `State`: `salesforce.md` 2.4 |  |
| salesforce leads | `PostalCode` | `PostalCode`: `salesforce.md` 2.4 |  |
| salesforce leads | `Country` | `Country`: `salesforce.md` 2.4 |  |
| salesforce leads | `StateCode` | `StateCode`: `salesforce.md` 2.4 |  |
| salesforce leads | `CountryCode` | `CountryCode`: `salesforce.md` 2.4 |  |
| salesforce leads | `Phone` | `Phone`: `salesforce.md` 2.4 |  |
| salesforce leads | `MobilePhone` | `MobilePhone`: `salesforce.md` 2.4, marked [M] |  |
| salesforce leads | `Fax` | `Fax`: `salesforce.md` 2.4, marked [M] |  |
| salesforce leads | `Email` | `Email`: `salesforce.md` 2.4 |  |
| salesforce leads | `Website` | `Website`: `salesforce.md` 2.4 |  |
| salesforce leads | `Description` | `Description`: `salesforce.md` 2.4 |  |
| salesforce leads | `LeadSource` | `LeadSource`: `salesforce.md` 2.4 |  |
| salesforce leads | `Status` | `Status`: `salesforce.md` 2.4 |  |
| salesforce leads | `Industry` | `Industry`: `salesforce.md` 2.4 |  |
| salesforce leads | `Rating` | `Rating`: `salesforce.md` 2.4 |  |
| salesforce leads | `AnnualRevenue` | `AnnualRevenue`: `salesforce.md` 2.4 |  |
| salesforce leads | `CurrencyIsoCode` | `CurrencyIsoCode`: `salesforce.md` 2.4 | `Currency`, `Currency code`, `Currency ISO code` |
| salesforce leads | `NumberOfEmployees` | `NumberOfEmployees`: `salesforce.md` 2.4 |  |
| salesforce leads | `HasOptedOutOfEmail` | `HasOptedOutOfEmail`: `salesforce.md` 2.4, marked [M] |  |
| salesforce leads | `DoNotCall` | `DoNotCall`: `salesforce.md` 2.4, marked [M] |  |
| salesforce leads | `IsConverted` | `IsConverted`: `salesforce.md` 2.4 |  |
| salesforce leads | `ConvertedDate` | `ConvertedDate`: `salesforce.md` 2.4 |  |
| salesforce leads | `ConvertedAccountId` | `ConvertedAccountId`: `salesforce.md` 2.4 |  |
| salesforce leads | `ConvertedContactId` | `ConvertedContactId`: `salesforce.md` 2.4 |  |
| salesforce leads | `ConvertedOpportunityId` | `ConvertedOpportunityId`: `salesforce.md` 2.4 |  |
| salesforce leads | `IsUnreadByOwner` | `IsUnreadByOwner`: `salesforce.md` 2.4 |  |
| salesforce leads | `OwnerId` | `OwnerId`: `salesforce.md` 2.4 |  |
| salesforce leads | `CreatedDate` | `CreatedDate`: `salesforce.md` 2.4 |  |
| salesforce leads | `CreatedById` | `CreatedById`: `salesforce.md` 2.4 |  |
| salesforce leads | `LastModifiedDate` | `LastModifiedDate`: `salesforce.md` 2.4 |  |
| salesforce leads | `LastModifiedById` | `LastModifiedById`: `salesforce.md` 2.4 |  |
| salesforce leads | `SystemModstamp` | `SystemModstamp`: `salesforce.md` 2.4 |  |
| salesforce leads | `IsDeleted` | `IsDeleted`: `salesforce.md` 2.4 |  |
| salesforce leads | `LastActivityDate` | `LastActivityDate`: `salesforce.md` 2.4 |  |
| salesforce leads | `RecordTypeId` | `RecordTypeId`: `salesforce.md` 2.4 |  |
| salesforce leads | `MasterRecordId` | `MasterRecordId`: `salesforce.md` 2.4 |  |
| salesforce leads | `Jigsaw` | `Jigsaw`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `Id` | `Id`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `AccountId` | `AccountId`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `ContactId` | `ContactId`: `salesforce.md` 2.4, marked [M] |  |
| salesforce opportunities | `Name` | `Name`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `StageName` | `StageName`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `IsWon` | `IsWon`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `IsClosed` | `IsClosed`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `Amount` | `Amount`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `CurrencyIsoCode` | `CurrencyIsoCode`: `salesforce.md` 2.4, marked [M] | `Currency`, `Currency code`, `Currency ISO code` |
| salesforce opportunities | `Probability` | `Probability`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `CloseDate` | `CloseDate`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `Type` | `Type`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `NextStep` | `NextStep`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `LeadSource` | `LeadSource`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `TotalOpportunityQuantity` | `TotalOpportunityQuantity`: `salesforce.md` 2.4, marked [M] |  |
| salesforce opportunities | `Description` | `Description`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `OwnerId` | `OwnerId`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `ForecastCategory` | `ForecastCategory`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `ForecastCategoryName` | `ForecastCategoryName`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `ExpectedRevenue` | `ExpectedRevenue`: `salesforce.md` 2.4, marked [M] |  |
| salesforce opportunities | `FiscalYear` | `FiscalYear`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `FiscalQuarter` | `FiscalQuarter`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `CampaignId` | `CampaignId`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `HasOpportunityLineItem` | `HasOpportunityLineItem`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `Pricebook2Id` | `Pricebook2Id`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `CreatedDate` | `CreatedDate`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `CreatedById` | `CreatedById`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `LastModifiedDate` | `LastModifiedDate`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `LastModifiedById` | `LastModifiedById`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `SystemModstamp` | `SystemModstamp`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `IsDeleted` | `IsDeleted`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `LastActivityDate` | `LastActivityDate`: `salesforce.md` 2.4 |  |
| salesforce opportunities | `RecordTypeId` | `RecordTypeId`: `salesforce.md` 2.4 |  |
| salesforce tasks | `Id` | `Id`: `salesforce.md` 2.4 |  |
| salesforce tasks | `WhoId` | `WhoId`: `salesforce.md` 2.4 |  |
| salesforce tasks | `WhatId` | `WhatId`: `salesforce.md` 2.4 |  |
| salesforce tasks | `AccountId` | `AccountId`: `salesforce.md` 2.4 |  |
| salesforce tasks | `Subject` | `Subject`: `salesforce.md` 2.4 |  |
| salesforce tasks | `ActivityDate` | `ActivityDate`: `salesforce.md` 2.4 |  |
| salesforce tasks | `Status` | `Status`: `salesforce.md` 2.4 |  |
| salesforce tasks | `IsClosed` | `IsClosed`: `salesforce.md` 2.4 |  |
| salesforce tasks | `Priority` | `Priority`: `salesforce.md` 2.4 |  |
| salesforce tasks | `IsHighPriority` | `IsHighPriority`: `salesforce.md` 2.4 |  |
| salesforce tasks | `Description` | `Description`: `salesforce.md` 2.4 |  |
| salesforce tasks | `TaskSubtype` | `TaskSubtype`: `salesforce.md` 2.4 |  |
| salesforce tasks | `CallType` | `CallType`: `salesforce.md` 2.4 |  |
| salesforce tasks | `CallDurationInSeconds` | `CallDurationInSeconds`: `salesforce.md` 2.4 |  |
| salesforce tasks | `CallDisposition` | `CallDisposition`: `salesforce.md` 2.4 |  |
| salesforce tasks | `CallObject` | `CallObject`: `salesforce.md` 2.4 |  |
| salesforce tasks | `ReminderDateTime` | `ReminderDateTime`: `salesforce.md` 2.4 |  |
| salesforce tasks | `IsReminderSet` | `IsReminderSet`: `salesforce.md` 2.4 |  |
| salesforce tasks | `IsArchived` | `IsArchived`: `salesforce.md` 2.4 |  |
| salesforce tasks | `CompletedDateTime` | `CompletedDateTime`: `salesforce.md` 2.4, marked [M] |  |
| salesforce tasks | `IsRecurrence` |  | `IsRecurrence` |
| salesforce tasks | `RecurrenceActivityId` |  | `RecurrenceActivityId` |
| salesforce tasks | `RecurrenceStartDateOnly` |  | `RecurrenceStartDateOnly` |
| salesforce tasks | `RecurrenceEndDateOnly` |  | `RecurrenceEndDateOnly` |
| salesforce tasks | `RecurrenceTimeZoneSidKey` |  | `RecurrenceTimeZoneSidKey` |
| salesforce tasks | `RecurrenceType` |  | `RecurrenceType` |
| salesforce tasks | `RecurrenceInterval` |  | `RecurrenceInterval` |
| salesforce tasks | `RecurrenceDayOfWeekMask` |  | `RecurrenceDayOfWeekMask` |
| salesforce tasks | `RecurrenceDayOfMonth` |  | `RecurrenceDayOfMonth` |
| salesforce tasks | `RecurrenceInstance` |  | `RecurrenceInstance` |
| salesforce tasks | `RecurrenceMonthOfYear` |  | `RecurrenceMonthOfYear` |
| salesforce tasks | `RecurrenceRegeneratedType` |  | `RecurrenceRegeneratedType` |
| salesforce tasks | `OwnerId` | `OwnerId`: `salesforce.md` 2.4 |  |
| salesforce tasks | `CreatedDate` | `CreatedDate`: `salesforce.md` 2.4 |  |
| salesforce tasks | `CreatedById` | `CreatedById`: `salesforce.md` 2.4 |  |
| salesforce tasks | `LastModifiedDate` | `LastModifiedDate`: `salesforce.md` 2.4 |  |
| salesforce tasks | `LastModifiedById` | `LastModifiedById`: `salesforce.md` 2.4 |  |
| salesforce tasks | `SystemModstamp` | `SystemModstamp`: `salesforce.md` 2.4 |  |
| salesforce tasks | `IsDeleted` | `IsDeleted`: `salesforce.md` 2.4 |  |
| salesforce tasks | `LastActivityDate` | `LastActivityDate`: `salesforce.md` 2.4 |  |
| salesforce tasks | `RecordTypeId` | `RecordTypeId`: `salesforce.md` 2.4 |  |
| salesforce tasks | `CurrencyIsoCode` | `CurrencyIsoCode`: `salesforce.md` 2.4 |  |
| salesforce notes | `Id` | `Id`: `salesforce.md` 2.4 |  |
| salesforce notes | `ParentId` | `ParentId`: `salesforce.md` 2.4 |  |
| salesforce notes | `Title` | `Title`: `salesforce.md` 2.4 |  |
| salesforce notes | `Body` | `Body`: `salesforce.md` 2.4 |  |
| salesforce notes | `IsPrivate` | `IsPrivate`: `salesforce.md` 2.4 |  |
| salesforce notes | `OwnerId` | `OwnerId`: `salesforce.md` 2.4 |  |
| salesforce notes | `CreatedDate` | `CreatedDate`: `salesforce.md` 2.4 |  |
| salesforce notes | `CreatedById` | `CreatedById`: `salesforce.md` 2.4 |  |
| salesforce notes | `LastModifiedDate` | `LastModifiedDate`: `salesforce.md` 2.4 |  |
| salesforce notes | `LastModifiedById` | `LastModifiedById`: `salesforce.md` 2.4 |  |
| salesforce notes | `SystemModstamp` | `SystemModstamp`: `salesforce.md` 2.4 |  |
| salesforce notes | `IsDeleted` | `IsDeleted`: `salesforce.md` 2.4 |  |
| salesforce notes | `LastActivityDate` | `LastActivityDate`: `salesforce.md` 2.4 |  |
| salesforce notes | `RecordTypeId` | `RecordTypeId`: `salesforce.md` 2.4 |  |
| zoho-crm accounts | `Record Id` | `Record Id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Account Owner.id` | `Account Owner.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Account Owner` | `Account Owner`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Created By.id` | `Created By.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Created By` | `Created By`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Modified By.id` | `Modified By.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Modified By` | `Modified By`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Created Time` | `Created Time`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Modified Time` | `Modified Time`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Last Activity Time` | `Last Activity Time`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Tag` | `Tag`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Description` | `Description`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Rating` | `Rating`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Account Name` | `Account Name`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Phone` | `Phone`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Account Site` | `Account Site`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Fax` | `Fax`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Parent Account.id` | `Parent Account.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Parent Account` | `Parent Account`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Website` | `Website`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Account Number` | `Account Number`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Ticker Symbol` | `Ticker Symbol`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Account Type` | `Account Type`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Ownership` | `Ownership`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Industry` | `Industry`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Employees` | `Employees`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Annual Revenue` | `Annual Revenue`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `SIC Code` | `SIC Code`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Billing Street` | `Billing Street`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Billing City` | `Billing City`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Billing State` | `Billing State`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Billing Code` | `Billing Code`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Billing Country` | `Billing Country`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Shipping Street` | `Shipping Street`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Shipping City` | `Shipping City`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Shipping State` | `Shipping State`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Shipping Code` | `Shipping Code`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm accounts | `Shipping Country` | `Shipping Country`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Record Id` | `Record Id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Contact Owner.id` | `Contact Owner.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Contact Owner` | `Contact Owner`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Created By.id` | `Created By.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Created By` | `Created By`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Modified By.id` | `Modified By.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Modified By` | `Modified By`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Created Time` | `Created Time`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Modified Time` | `Modified Time`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Last Activity Time` | `Last Activity Time`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Tag` | `Tag`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Description` | `Description`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Lead Source` | `Lead Source`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `First Name` | `First Name`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Last Name` | `Last Name`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Account Name.id` | `Account Name.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Account Name` | `Account Name`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Vendor Name` | `Vendor Name`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Vendor Name.id` | `Vendor Name.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Email` | `Email`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Secondary Email` | `Secondary Email`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Title` | `Title`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Department` | `Department`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Phone` | `Phone`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Home Phone` | `Home Phone`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Other Phone` | `Other Phone`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Fax` | `Fax`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Mobile` | `Mobile`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Date of Birth` | `Date of Birth`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Assistant` | `Assistant`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Asst Phone` | `Asst Phone`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Email Opt Out` | `Email Opt Out`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Skype ID` | `Skype ID`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Salutation` | `Salutation`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Twitter` | `Twitter`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Reporting To.id` | `Reporting To.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Reporting To` | `Reporting To`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Mailing Street` | `Mailing Street`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Mailing City` | `Mailing City`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Mailing State` | `Mailing State`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Mailing Zip` | `Mailing Zip`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Mailing Country` | `Mailing Country`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Other Street` | `Other Street`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Other City` | `Other City`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Other State` | `Other State`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Other Zip` | `Other Zip`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm contacts | `Other Country` | `Other Country`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Record Id` | `Record Id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Lead Owner.id` | `Lead Owner.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Lead Owner` | `Lead Owner`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Created By.id` | `Created By.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Created By` | `Created By`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Modified By.id` | `Modified By.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Modified By` | `Modified By`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Created Time` | `Created Time`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Modified Time` | `Modified Time`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Last Activity Time` | `Last Activity Time`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Tag` | `Tag`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Description` | `Description`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Company` | `Company`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `First Name` | `First Name`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Last Name` | `Last Name`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Title` | `Title`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Email` | `Email`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Secondary Email` | `Secondary Email`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Phone` | `Phone`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Fax` | `Fax`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Mobile` | `Mobile`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Website` | `Website`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Lead Source` | `Lead Source`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Lead Status` | `Lead Status`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Industry` | `Industry`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `No. of Employees` | `No. of Employees`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Annual Revenue` | `Annual Revenue`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Rating` | `Rating`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Email Opt Out` | `Email Opt Out`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Skype ID` | `Skype ID`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Salutation` | `Salutation`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Twitter` | `Twitter`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Street` | `Street`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `City` | `City`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `State` | `State`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Zip Code` | `Zip Code`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm leads | `Country` | `Country`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Record Id` | `Record Id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Deal Owner.id` | `Deal Owner.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Deal Owner` | `Deal Owner`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Created By.id` | `Created By.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Created By` | `Created By`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Modified By.id` | `Modified By.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Modified By` | `Modified By`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Created Time` | `Created Time`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Modified Time` | `Modified Time`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Last Activity Time` | `Last Activity Time`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Tag` | `Tag`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Description` | `Description`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Amount` | `Amount`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Currency` | `Currency`: memory | `Currency code`, `Currency ISO code` |
| zoho-crm deals | `Deal Name` | `Deal Name`, `Potential Name`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Closing Date` | `Closing Date`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Account Name.id` | `Account Name.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Account Name` | `Account Name`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Contact Name.id` | `Contact Name.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Contact Name` | `Contact Name`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Stage` | `Stage`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Type` | `Type`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Probability (%)` | `Probability (%)`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Next Step` | `Next Step`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Expected Revenue` | `Expected Revenue`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Lead Source` | `Lead Source`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Campaign Source` | `Campaign Source`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Campaign Source.id` | `Campaign Source.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Pipeline` | `Pipeline`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Reason For Loss` | `Reason For Loss`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Overall Sales Duration` | `Overall Sales Duration`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm deals | `Sales Cycle Duration` | `Sales Cycle Duration`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm tasks | `Record Id` | `Record Id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm tasks | `Task Owner.id` | `Task Owner.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm tasks | `Task Owner` | `Task Owner`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm tasks | `Created By.id` | `Created By.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm tasks | `Created By` | `Created By`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm tasks | `Modified By.id` | `Modified By.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm tasks | `Modified By` | `Modified By`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm tasks | `Created Time` | `Created Time`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm tasks | `Modified Time` | `Modified Time`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm tasks | `Last Activity Time` | `Last Activity Time`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm tasks | `Tag` | `Tag`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm tasks | `Description` | `Description`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm tasks | `Subject` | `Subject`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm tasks | `Due Date` | `Due Date`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm tasks | `Contact Name.id` | `Contact Name.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm tasks | `Contact Name` | `Contact Name`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm tasks | `Related To.id` | `Related To.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm tasks | `Related To` | `Related To`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm tasks | `Status` | `Status`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm tasks | `Priority` | `Priority`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm tasks | `Closed Time` | `Closed Time`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm notes | `Record Id` | `Record Id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm notes | `Note Owner.id` | `Note Owner.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm notes | `Note Owner` | `Note Owner`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm notes | `Created By.id` | `Created By.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm notes | `Created By` | `Created By`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm notes | `Modified By.id` | `Modified By.id`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm notes | `Modified By` | `Modified By`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm notes | `Created Time` | `Created Time`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm notes | `Modified Time` | `Modified Time`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm notes | `Last Activity Time` | `Last Activity Time`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm notes | `Tag` | `Tag`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm notes | `Note Title` | `Note Title`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm notes | `Note Content` | `Note Content`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm notes | `Description` | `Description`: `zoho-crm.md` 2.4, marked [M] |  |
| zoho-crm notes | `Parent ID` | `Parent ID`: `zoho-crm.md` 2.4, marked [M] |  |
