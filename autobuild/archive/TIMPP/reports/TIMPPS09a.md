STATUS: DONE

# TIMPPS09a · Vendor facts: what is missing or wrong in the profiles

Changed: the seven files of `templates/crm/intake/profiles/`, `templates/crm/intake/README.md`, eight lines in `docs/DECISIONS.md`. `concepts.json` was read; nothing in it was wrong. No fixture, test, tool or package changed.

The vendors' sites could not be reached and there is no real export. Everything marked `memory` is my knowledge of the vendor, not a checked fact.

The finding behind most repairs: in a recognised table the rules make a **new field of every filled column that no group names** (tried with extra columns in the fixture exports). A private column the notes lack is therefore imported unasked, not left alone.

| profile | missing | wrong | done |
| --- | --- | --- | --- |
| `hubspot` | the opt-out `Unsubscribed from all email`; private columns (date of birth, gender, civil and military status, schooling); `Is closed won`, `Is closed lost`; primary company, salutation, fax, website, language, last activity, company type, next step, last modified; the property list the note advises to ask for | a won sale in a stage with the customer's own name (`Vunnen`) stayed an open stage; label of `industry_detail` (shared) | all added from memory; the two flags override the stage; `property-definitions` left out |
| `pipedrive` | currency header `Deal - Currency of Value`; organization and contact person of a deal by their own columns and ids; home and other e-mail and phone; job title, postal address, notes, marketing status; website, industry, employees, revenue, address parts of an organization; probability; birthday (private) | `projects` came in as interactions; the README had not said that leads are in no table | all added from memory; `projects` left out; README corrected |
| `salesforce` | gender identity and pronouns, birth date of person accounts (private); middle name and suffix; account site, rating, number, ownership, ticker, SIC number; the tables `Individual` and `Group` | with `IsClosed` but no `IsWon` every won sale became lost; `CaseNumber` alone, or two times, made a foreign file Salesforce; `SicDesc` (words) was labelled `SIC code`; label of `notes` | `IsWon` required; left-out tables tightened; columns and two left-out tables added; labels changed |
| `zoho-crm` | `Potential Owner` beside `Potential Name`; `Currency` of accounts and leads; converted leads; unsubscribed mode and time; `Full Name` | an annual revenue took the workspace's currency even where the row named another; deals and products were known by three general columns; opt-out read only `true` and `false`; label of `notes` | aliases and groups added; `Closing Date` and `Product Owner` required; a contact is also found by `Full Name`; limit `row-filter` named |
| `jobber` | the seven reports the note lists (quotes, requests, one-off and recurring jobs, visits, invoices, clients), each row with a client's name, most with e-mail and phone | label of `notes` | the seven reports left out |
| `google-contacts` | relations and events 3 to 5 (private; the list stops at 2) | label of `notes` | named as private in both header sets |
| `outlook-contacts` | `yes`, `no`, `ja`, `nej` for `Private` | label of `notes` | words added; form of address, mobile number and private columns were looked at and are right |

## Done when

**Typecheck, lint and check pass.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `exit 0` (`verify: ok in 0.5 s`, `4.2 s`, `80.9 s`). No full verify in this step.

**The three test files pass unchanged with every title.** The step's own test command from the plan exits 0, so every title it counts is there and passed; `git diff` over `tools`, `packages`, `autobuild/steps`, the fixtures and `concepts.json` is empty. Without the JSON reporter: `Test Files 3 passed (3)`, `Tests 223 passed (223)`. The plan's type check of the intake files exits 0 too.

**No figure of KIMP1a falls.** `pnpm exec tsx tools/kpi/crm-exports.ts --print`, the same before and after:

    all: recognised 100 % (39 of 39), wrong 0, rows 100 % (1491 of 1491), columns 100 % (906 of 906): met

Each of the seven systems is at 100 % too. These figures do not prove the additions: almost none of the new names is in a fixture.

**Every noted column is there.** `pnpm exec tsx autobuild/steps/timpp-noted.ts profiles hubspot pipedrive salesforce zoho-crm jobber google-contacts outlook-contacts` exits 0: `every noted column is there`.

**The report has the table and the three lists.** Above and below.

## Repaired:

- One label for `notes`: `Notes`, in all profiles (docs/DECISIONS.md).
- Tried by hand with small invented tables through `matchProfile`, `planFromProfile` and `applyPlan` (a throwaway script, not a test):
  - HubSpot: a sale in stage `Vunnen` with `Is Closed Won` = true is won, `Tappad` with `Is closed lost` is lost, `Offert` stays a new option.
  - Pipedrive: a deals file with only `Deal - Organization ID`, `Deal - Contact person` and `Deal - Currency of Value` gets company, contact and EUR.
  - Zoho: a `Potentials` file is recognised, its contact is found by `Full Name`, and a revenue marked EUR is EUR.
  - Salesforce: opportunities without `IsWon`, and a foreign calendar, are not recognised.
  - Date of birth, gender, gender identity and birthday are left open and not filled.
- The other new aliases were not tried one by one.

## Fixture findings:

- `fixtures/make/salesforce.ts`, `User`, `Case`, `Event`: they lack `SystemModstamp`, which every object of the Data Export has. With it these three left-out tables could require it. I tried that; `subset:` and `recognise: salesforce` failed, so cases now need `AccountId`, events `WhoId` and `WhatId`, and users are still known by `Username` and `IsActive` alone, which another system may have.
- `timpp-noted.json`, jobber, the four `Receives automatic …?` columns are `-system`. `false` there means that the client does not get those messages: nearer to an opt-out than to bookkeeping. They are shown as open, not filled.
- `timpp-noted.json`, salesforce leads: `fax_opt_out` is a new field of a contact only, so `HasOptedOutOfFax` of a lead has no field of the list; the rules make one. The same holds for `PersonHasOptedOutOfEmail` and `PersonDoNotCall` of a person account.
- None of the names added from memory is in the list or a fixture. If the reviewer agrees with them, the won and lost flags, the opt-outs and the private columns deserve a fixture column first.
- `timpp-noted.json`, pipedrive: no table for leads. The note (5) advises a deal in stage `lead`; its headers are unknown, so no table was made up.

## For the chain session:

- An unnamed column of a recognised table becomes a new field without a question. No profile can name every private column; a check of private words in the rules would be the general answer. HubSpot's export of all properties is the worst case: far more columns than the note's list.
- One separator for a multi-choice: Outlook's `Categories` under American settings (comma) become one tag. One value for a cell: two e-mail addresses in a cell (Jobber, Google) lose both.
- No row filter: private contacts, converted leads and deleted deals can only be marked, not left out.
- An owner written as a name (likely in HubSpot and Pipedrive exports) stays open: the format finds a user by e-mail or id only.
- A date column that fits both day-month and month-day is asked as `date_order`; Zoho and Pipedrive take the form from the user's settings, so this question will be common.
- A Swedish HubSpot export is recognised for contacts alone: the Swedish names of `Create date`, `Deal stage` and the owners are not known. One real export settles it.

Deviations:

- "Added only as a further alias" was read to allow new groups and later alternatives from memory, since the brief also asks for standard columns the notes lack. None goes before a noted name; HubSpot's flags are the one case where a memory column decides over a noted one (the stage), as Pipedrive's noted `Deal - Status` does.
- Salesforce opportunities without `IsWon` and Zoho deals without `Closing Date` are no longer recognised. Both columns are in every ordinary full export; the gain is no wrong lost sale and no foreign table.
- Pipedrive's `No consent` and `Archived` count as opted out (docs/DECISIONS.md).

Skipped: none.

Use of existing code (rule 14): profiles are product data, nothing generic was built, so nothing was searched.

UI deferred (rule 16): none.
