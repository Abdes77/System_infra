# TIMPPS06 · The profiles of Salesforce and Zoho CRM

## Outcome

Two more profiles, six tables of records each and those that must be left out, that pass the test of TIMPPS05 and reach the figures of KIMP1a at once. (Q40.43, Q40.45)

## Read

- `autobuild/SPEC.md` Q40.43; `autobuild/steps/TIMPP-DETAILS.md` A to D, G; `salesforce` and `zoho-crm` in `autobuild/steps/timpp-noted.json`: every column, its names and what it fills. **It is the contract of the mapping**; the bullets below say how
- `docs/design/part-40-vendors/salesforce.md` 2.1, 2.4, 2.5, 5.1 to 5.3; `docs/design/part-40-vendors/zoho-crm.md` 2.2 to 2.5, 5
- `templates/crm/intake/profiles/hubspot.json` and its README section (the shape); `tools/seed/crm-profiles.test.ts`, `tools/seed/profile-issues.ts`
- the header lines of the tables in `templates/crm/intake/fixtures/make/salesforce.ts`, `make/zoho-crm.ts`

## Owns

- templates/crm/intake/profiles/salesforce.json, profiles/zoho-crm.json; README.md sections `## salesforce`, `## zoho-crm`; docs/DECISIONS.md (added lines)

## Do not change

- The fixtures, `tools/**`, the other profiles, `packages/**`, `autobuild/steps/timpp-noted.*` (TIMPP-DETAILS A "A wrong fixture or test" and "A fault in `profile-plan.ts`").

## Interfaces

- **Salesforce:** aliases are the API names (`isdeleted`, `systemmodstamp`: `normalizeHeader` leaves them one word). The labels of a report export (note 2.2, 2.4) are **not** aliases: such a file has no ids and another form of dates. The Swedish labels of note 2.5 are guesses for reports: they go nowhere.
- `SystemModstamp` with the table's own telling column (`StageName`, `LastName` with `AccountId`, …) makes good required groups. `User`, `Case`, `Event`, `Campaign`, `CampaignMember` and `Quote` are `leaveOut` with a reason: `User.csv` looks like a list of people, and old staff must never become contacts.
- `Lead`: `FirstName` and `LastName` joined to `name`; `IsConverted` → `converted`; the other new fields of D. `Account` address: the `Billing…` parts joined with `, `.
- `StageName` → `stage` with two overrides: `iswon` (`1`, `true` → won), then `isclosed` (`1`, `true` → lost). `Task`: `IsClosed` → `done`, else `Status` (alternatives; `Completed` is true); `Status` → `status` in any case; `AccountId` is `duplicate`. `WhatId` → `deal` and `company`; `Description` → `description`; `TaskSubtype` → `activity_type`. `Note`: title and body joined with a line break into `body`; `ParentId` → `company`, `contact`, `deal`.
- `ParentId` of an account and `ReportsToId` of a contact link to a row of the same table by `sourceId`: `planIssues` allows a table that refers to itself.
- `LastActivityDate` → `last_activity`. Opt-outs are never dropped, the one for fax included.
- **Zoho:** labels; an id column `Account Name.id` normalizes to `account name id`: link by it, else by the name (alternatives); in the README the name column is `duplicate`. `Tag` → `tags`, separator `,`. A task's `Status` → `done` and `status`. `Deal Name` and `Potential Name` are one group. `Closed Won` → won, `Closed Lost`, `Closed Lost to Competition` → lost. `Probability (%)` is 0 to 100: `deal.probability`. A link in `Related To.id` or `Parent ID` as TIMPP-DETAILS D "Links".

**Report:** as TIMPPS05 (`## Column names`, the sentence, `KIMP1a:` for the two systems, `Limits:`, `Fixture findings:`).

## Done when

- `pnpm verify` exits 0 (TIMPP-DETAILS A; the report has `Verify: exit 0`)
- `pnpm exec tsx autobuild/steps/timpp-noted.ts profiles salesforce zoho-crm` exits 0
- `crm-profiles.test.ts` passes unchanged: `static:`, `owner:`, `readme:`, `named:`, `apart:`, `subset:` for both, 3 `none:`, `recognise:` and `columns:` for `salesforce` and `zoho-crm`, and still for the exports before
- `crm-exports-run.test.ts` passes unchanged with `1a recognised:`, `1a rows:`, `1a columns:`, `1a plan:` and `left out:` for `salesforce` and `zoho-crm` (their zips are unread before TIMPRS06, so the run takes the generator's tables; TIMPPS08b reads them), and still for the exports before
- at most three rounds of repair, then `STATUS: BLOCKED` with the misses by cause

## Out of scope

- Users as people (TIMPC); calls, events, quotes and products as records; report exports.
