# TIMPPS06 · The profiles of Salesforce and Zoho CRM

## Outcome

Two more profiles, six tables of records each and those that must be left out, that pass the test of TIMPPS05. (Q40.43)

## Read

- `autobuild/SPEC.md` Q40.43; `autobuild/steps/TIMPP-DETAILS.md` A to D
- `docs/design/part-40-vendors/salesforce.md` 2.1, 2.4, 2.5, 5.1 to 5.3; `docs/design/part-40-vendors/zoho-crm.md` 2.2 to 2.5, 5
- `templates/crm/intake/profiles/hubspot.json` and its README section (the shape); `tools/seed/crm-profiles.test.ts`, `tools/seed/profile-issues.ts`
- the header lines of the tables in `templates/crm/intake/fixtures/make/salesforce.ts`, `make/zoho-crm.ts`

## Owns

- templates/crm/intake/profiles/salesforce.json, profiles/zoho-crm.json; README.md sections `## salesforce`, `## zoho-crm`; docs/DECISIONS.md (added lines)

## Do not change

- The fixtures, `tools/**`, the other profiles, `packages/**` (TIMPP-DETAILS A "A wrong fixture or test").

## Interfaces

- **Salesforce:** aliases are the API names (`isdeleted`, `systemmodstamp`: `normalizeHeader` leaves them one word). The labels of a report export (note 2.2, 2.4) are **not** aliases: such a file has no ids and another form of dates. The guessed Swedish labels go nowhere.
- `SystemModstamp` with the table's own telling column (`StageName`, `LastName` with `AccountId`, …) makes good required groups. `User`, `Case`, `Event`, `Campaign`, `CampaignMember` and `Quote` are `leaveOut` with a reason: `User.csv` looks like a list of people, and old staff must never become contacts.
- `Lead`: `FirstName` and `LastName` joined to `name`; `IsConverted` → `converted`; the other new fields of D. `Account` address: the `Billing…` parts joined with `, `.
- `StageName` → `stage` with two overrides: `iswon` (`1`, `true` → won), then `isclosed` (`1`, `true` → lost). `Task`: `IsClosed` → `done`, else `Status` (alternatives; `Completed` is true). `WhatId` → `deal` and `company`; `Description` → `description`; `TaskSubtype` → `activity_type`. `Note`: title and body joined with a line break into `body`; `ParentId` → `company`, `contact`, `deal`.
- `LastActivityDate` → `last_activity`. Opt-outs are never dropped.
- **Zoho:** labels; an id column `Account Name.id` normalizes to `account name id`: link by it, else by the name (alternatives), and the name column is `duplicate`. `Tag` → `tags`, separator `,`. `Closed Won` → won, `Closed Lost`, `Closed Lost to Competition` → lost. `Probability (%)` is 0 to 100: `deal.probability`. A link in `Related To.id` or `Parent ID` as TIMPP-DETAILS D "Links".

**Report:** as TIMPPS05 (`## Column names`, the sentence, `Limits:`, `Fixture findings:`).

## Done when

- `pnpm verify` exits 0 (TIMPP-DETAILS A; the report has `Verify: exit 0`)
- `crm-profiles.test.ts` passes unchanged: `static:`, `owner:`, `readme:`, `apart:`, `subset:` for both, `recognise:` and `columns:` for `salesforce` and `zoho-crm`, and still for the exports before
- at most three rounds of repair, then `STATUS: BLOCKED` with the misses by cause

## Out of scope

- Users as people (TIMPC); calls, events, quotes and products as records; report exports.
