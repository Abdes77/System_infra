# TIMPPS04b · Fixture exports: Salesforce and Zoho CRM

## Outcome

The two larger systems, six tables of records each and some that must be left out, get fixture exports and expected values in the frame of TIMPPS04a1. (Q40.45)

## Read

- `autobuild/steps/TIMPP-DETAILS.md` A, B4, B6, D, E, G; `salesforce` and `zoho-crm` in `autobuild/steps/timpp-noted.json`: each column with the keys it fills
- `templates/crm/intake/fixtures/types.ts`, `index.ts`, `make/frame.ts` (the helpers of every maker), `make/hubspot.ts`; `tools/seed/crm-exports.test.ts`; `templates/crm/intake/README.md`
- `docs/design/part-40-vendors/salesforce.md` 2.1, 2.4 (Account, Contact, Lead, Opportunity, Task, Event, Note, Case, User), 2.5, 5.1, 5.2
- `docs/design/part-40-vendors/zoho-crm.md` 2.2 to 2.5, 5

## Owns

- templates/crm/intake/fixtures/make/salesforce.ts, make/zoho-crm.ts, their folders under files/ and expected/, one line each in index.ts; added people in make/people.ts (nothing written before may change)
- templates/crm/intake/README.md section "Fixtures" (added lines); docs/DECISIONS.md (added lines)

## Do not change

- The fixtures of other systems, `types.ts`, `tools/**` (TIMPP-DETAILS A "A wrong fixture or test"); `packages/**`; the list and its checker in `autobuild/steps`.

## Interfaces

- **Every column of the list** without a condition stands in the table, the system columns included, with the `to` of the list; the bullets below say what the cells hold.
- Exports `salesforce` (language `en`; one zip with `Account.csv`, `Contact.csv`, `Lead.csv`, `Opportunity.csv`, `Task.csv`, `Note.csv`, and to be left out `User.csv`, `Case.csv`, `Event.csv`: `type: null`) and `zoho-crm` (one zip with `Accounts_001.csv`, `Contacts_001.csv`, `Leads_001.csv`, `Deals_001.csv`, `Tasks_001.csv`, `Notes_001.csv`, and to be left out `Calls_001.csv`).
- `User.csv` has first and last names, e-mail and phone like a list of people: that is why it is there.
- Salesforce: 18-character ids of invented letters with the usual three-letter beginnings (`001`, `003`, `00Q`, `006`, `00T`, `005`), system columns as in the note, `CurrencyIsoCode` on the opportunities. `IsWon` and `IsClosed` decide the stage: a won one, a lost one, an own stage that is won, and open ones (all three columns have `to: ['stage']`). A task whose `WhatId` is an account and one whose is an opportunity (both expected as reference
  for `deal` **and** `company`: the plan cannot tell them apart, limit `mixed-ids`), and its `AccountId` (`to: null`); a note on each kind of parent, the same way. `OwnerId` by source id, with `ownerId` too.
- Leads: converted and not (`converted` true and false), a converted one with the ids of its account, contact and opportunity in this export. Accounts with a parent account and contacts who report to another contact, both rows of the same table.
- Opt-outs: `HasOptedOutOfEmail`, `HasOptedOutOfFax` and `DoNotCall` true and false.
- Zoho: ids with and without `zcrm_` (the same form on both sides of a link), the `.id` columns, the name column beside each (`to: null`), `Closed Won` and `Closed Lost`, a stage that is a new option, `Potential Name` in no file but named in the README as an alias to accept.
- Date-times: Salesforce UTC without a sign, Zoho local time of the workspace; dates as each note says. One column of the customer's own (`own: true`) with a date and time; Salesforce's is named like a custom field (`…__c`).

## Done when

- typecheck, lint and check pass (`node tools/verify.mjs --only …`); no full verify in this step (`pnpm verify` runs in a later step and must then exit 0)
- `pnpm exec tsx autobuild/steps/timpp-noted.ts fixtures salesforce zoho-crm` exits 0
- `crm-exports.test.ts` passes unchanged with its five titles for `salesforce` and for `zoho-crm`, and the earlier exports. Both are zips, and `readSource` opens zips now: `crm-exports-run.test.ts` passes unchanged with `1a read: salesforce` and `1a read: zoho-crm`, the reader giving exactly the generator's tables (a table in a zip is named by its path without the extension: `a/Lead.csv` is `a/Lead`; the fixtures name theirs so). Besides, open each written zip once with another program (`python3 -m zipfile -l` and its `csv` module) and
  say in the report that rows and columns agree
- the README names every header that came from memory; all written files together stay under 2 MB; the earlier written files are byte for byte the same

## Out of scope

- Profiles (TIMPPS06); deleted rows and new-style notes: name them in the report, make no rows of them.
