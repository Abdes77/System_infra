# TIMPPS04b · Fixture exports: Salesforce and Zoho CRM

## Outcome

The two larger systems, six tables of records each and some that must be left out, get fixture exports and expected values in the frame of TIMPPS04a1. (Q40.45)

## Read

- `autobuild/steps/TIMPP-DETAILS.md` A, D, E; `templates/crm/intake/fixtures/types.ts`, `index.ts`, `make/hubspot.ts`; `tools/seed/crm-exports.test.ts`; `templates/crm/intake/README.md`
- `docs/design/part-40-vendors/salesforce.md` 2.1, 2.4 (Account, Contact, Lead, Opportunity, Task, Event, Note, Case, User), 2.5, 5.1, 5.2
- `docs/design/part-40-vendors/zoho-crm.md` 2.2 to 2.5, 5

## Owns

- templates/crm/intake/fixtures/make/salesforce.ts, make/zoho-crm.ts, their folders under files/ and expected/, one line each in index.ts; added people in make/people.ts (nothing written before may change)
- templates/crm/intake/README.md section "Fixtures" (added lines); docs/DECISIONS.md (added lines)

## Do not change

- The fixtures of other systems, `types.ts`, `tools/**` (TIMPP-DETAILS A "A wrong fixture or test"); `packages/**`.

## Interfaces

- Exports `salesforce` (language `en`; one zip with `Account.csv`, `Contact.csv`, `Lead.csv`, `Opportunity.csv`, `Task.csv`, `Note.csv`, and to be left out `User.csv`, `Case.csv`, `Event.csv`: `type: null`) and `zoho-crm` (one zip with `Accounts_001.csv`, `Contacts_001.csv`, `Leads_001.csv`, `Deals_001.csv`, `Tasks_001.csv`, `Notes_001.csv`, and to be left out `Calls_001.csv`).
- `User.csv` has first and last names, e-mail and phone like a list of people: that is why it is there.
- Salesforce: 18-character ids of invented letters with the usual three-letter beginnings (`001`, `003`, `00Q`, `006`, `00T`, `005`), system columns as in the note, `CurrencyIsoCode` on the opportunities. `IsWon` and `IsClosed` decide the stage: a won one, a lost one, an own stage that is won, and open ones (all three columns have `to: ['stage']`). A task whose `WhatId` is an account and one whose is an opportunity (both expected as reference
  for `deal` **and** `company`: the plan cannot tell them apart, limit `mixed-ids`); a note on each kind of parent, the same way. `OwnerId` by source id, with `ownerId` too.
- Leads: converted and not (`converted` true and false).
- Zoho: ids with and without `zcrm_` (the same form on both sides of a link), the `.id` columns, the name column beside each (`to: null`), `Closed Won` and `Closed Lost`, a stage that is a new option, `Potential Name` in no file but named in the README as an alias to accept.
- Date-times: Salesforce UTC without a sign, Zoho local time of the workspace; dates as each note says. One column with a date and time that no profile will list.

## Done when

- typecheck, lint and check pass (`node tools/verify.mjs --only …`); no full verify in this step (`pnpm verify` runs in a later step and must then exit 0)
- `crm-exports.test.ts` passes unchanged with its five titles for `salesforce` and for `zoho-crm`, and the earlier exports
- the README names every header that came from memory; all written files together stay under 2 MB; the earlier written files are byte for byte the same

## Out of scope

- Profiles (TIMPPS06); deleted rows and new-style notes: name them in the report, make no rows of them.
