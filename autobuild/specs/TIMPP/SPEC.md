# Spec of track TIMPP: profiles of known exports

Part 40 (`docs/design/part-40.md`, sections 3, 5 and 14; decisions M2, M3, M11, M15). When a
customer uploads the export of a system we know (HubSpot, Pipedrive, Salesforce, Zoho CRM, Jobber,
or a plain address book), the import plan comes ready-made from a *profile* and nobody maps a
column. Step ids are `TIMPPS01` to `TIMPPS10`. No migration, no online step, no procedure, no
screen. Branch `claude/final-build-timpp`. Needs: TIMPK and TIMPR in `main`. The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

Words: a *profile* is a data file that says how the tables of one system's export become records.
An *alias* is one of the names a column of that export has (the export of a vendor comes in the
language of the customer's account). A *binding* says which field of which record type of a
template holds a concept of the dictionary.

## Where the track starts

- `@erp/intake` (TIMPK) holds the plan format, `proposePlan`, `normalizeHeader`,
  `tableSignature`, the dictionaries and the concepts. `@erp/intake-files` (TIMPR) reads files
  into bundles. Read both packages' `src/index.ts` and tests first: this track adds to
  `@erp/intake` and changes nothing that exists in it.
- The CRM template is `templates/crm/` (`template.json`, `objects/*.json`). `CLAUDE.md` and the
  check `no-crm-code` keep every word about its record types out of `packages/` and `apps/`:
  profiles and bindings are data under `templates/crm/intake/`, and the code that reads them
  knows types and fields only as keys it is handed.
- Find how `templates/crm` is loaded and tested today and put the loader and the tests of the
  data beside that; add no second way to load a template.
- Vendors' export formats are learned from their public documentation and help pages. Column
  names are facts and may be listed; copy no file, sample or code of a vendor or of another
  project (`CLAUDE.md`, "Licences"; SPEC section 4). Fixture exports are written by this track
  with made-up people and companies.

## Requirements

- **Q40.40 The profile format.** In `@erp/intake`, `profileSchema` (zod) and its type:
  `{ id, version: 1, system: { name, kind: 'crm' | 'field_service' | 'address_book' | 'sheet' },
  tables: ProfileTable[], notes?: language map }`; a `ProfileTable` is `{ id, recognise: {
  required: string[][], optional?: string[][], fileNames?: string[] }, object }`, where each
  entry of `required` is the aliases of one column (normalized with `normalizeHeader`; the table
  is recognised when every required column has one alias present), and `object` is a
  `PlanObject` of design 14.3 whose `from.column` names are alias groups by id, not literal
  headers. Limits: 40 tables, 300 columns a table, 40 aliases a column, 262,144 bytes a file.
- **Q40.41 Recognising and applying.** `matchProfile(tables: { name, columns }[], profiles) →
  { profileId, score, tables: { table, profileTable }[] } | null`: the profile with the largest
  share of the bundle's tables recognised, at least one; a tie is `null` (never a guess).
  `planFromProfile(profile, match, tables, targets) → { plan, open }`: the profile's objects with
  the aliases replaced by the real headers; a column of the file the profile does not know goes
  through `proposePlan`'s rules for that table and is otherwise listed in `open`; a profile field
  whose target is missing in `targets` (the customer removed it) is left out and listed in
  `open`. The plan passes `planSchema` and has no error in `planIssues`.
- **Q40.42 Bindings.** `templates/crm/intake/concepts.json`: for each record type of the
  template that takes imports (company, contact, deal, lead, interaction, note, task; not the
  inbox and booking types), the concepts of the dictionary its fields hold. A loader beside the
  template's loader gives `TargetField.concepts` from it. Every concept named exists in the
  dictionary; every field named exists in the template.
- **Q40.43 The first profiles.** `templates/crm/intake/profiles/*.json` for the exports of
  HubSpot (contacts, companies, deals, tickets left out, notes and tasks where the export has
  them), Pipedrive (people, organisations, deals, activities, notes), Salesforce (the Data
  Export files Account, Contact, Lead, Opportunity, Task, Note), Zoho CRM (Accounts, Contacts,
  Leads, Deals, Tasks, Notes), Jobber (clients, with properties as address fields), and a plain
  address book (the fixed columns of the vCard reader of design 14.2, and the Google Contacts
  and Outlook CSV exports). Each with English and Swedish aliases where the vendor's export is
  translated; stages and statuses mapped with `choice` and `other: 'new'`; the owner by e-mail
  (`user`, `by: 'email'`); references between the export's tables (`reference`, by the source's
  id); the source's own id as `sourceId`. What an export does not hold is not invented.
- **Q40.44 The check.** A test (and, if the house has a check for template data, a line there)
  that every profile file passes `profileSchema`, names only types and fields of the template
  and options that exist or `newOption`, uses each alias once per table, and that no two
  profiles recognise the same fixture table.
- **Q40.45 Proof.** For each profile a fixture export written by the track (`test/fixtures/`,
  made by a script, in the vendor's column names in English and, where translated, Swedish;
  at least 40 rows a table with references between tables, empty cells, two date forms, long
  notes): read with `readSource`, recognised, planned and applied to every row. KIMP1a: 100 %
  of fixture tables recognised by the right profile and none by a wrong one; 100 % of rows end
  as values or as a row issue with a code, none thrown; at least 95 % of the columns the
  profile lists are filled as the fixture's expected values say. Twenty tables of TIMPK's
  fixture set that are no vendor's export must match no profile.
- **Q40.46 Documents.** `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/HOWTO.md` ("Add a
  profile of a system's export"), `docs/HUMAN_TODO.md` (one line: a real export of each system
  from a test account, to confirm the column names; design section 11).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KIMP1a known exports | as Q40.45 | the profile tests (the run prints the three figures per system) |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing yet. With TIMPS, an export of a known system is understood without mapping.

## Frozen clauses changed

None.

## Out of scope

- Connecting to a vendor's API (TIMPV1 to TIMPV4). Preferences such as pipelines, custom fields
  and users of the old system (TIMPC). Files attached to records (TIMPF). Learned profiles in the
  platform schema (TIMPL). Tables, procedures, jobs, screens.
- ServiceTitan, Housecall Pro, monday.com, Airtable and Notion exports: with their connections.

## Decisions taken by default

- A profile is chosen only when it is the single best match; otherwise the rules and the AI
  propose, as for an unknown file.
- A column the profile does not know is kept (as a new field, if the customer allows new
  fields), not dropped: nothing is lost silently (design, summary).

## Step outline

Tier and effort are suggestions. No step changes isolation, sign-in or permissions. The gates
follow `autobuild/CHAIN_D.md` and difference 8 of `autobuild/CHAIN_C.md`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPPS01 | What exists; the profile format | build | The reading of TIMPK's and TIMPR's packages and of the template's loader, noted in the report; `profileSchema` and its fixed cases | opus, high | opus, high | Q40.40 |
| TIMPPS02 | Recognising and applying | build | `matchProfile`, `planFromProfile` with made-up profiles and tables (no CRM word in the package) | opus, high | opus, high | Q40.41 |
| TIMPPS03 | Bindings and the loader | build | `concepts.json`, the loader, its checks | opus, medium | opus, medium | Q40.42 |
| TIMPPS04 | Fixtures first | test | The fixture exports and expected values of every system, the runner that prints KIMP1a (failing until S05 to S08) | opus, high | opus, high | Q40.45 |
| TIMPPS05 | HubSpot and Pipedrive | build | The two profiles, their fixtures passing | opus, high | opus, high | Q40.43 |
| TIMPPS06 | Salesforce and Zoho CRM | build | The two profiles, their fixtures passing | opus, high | opus, high | Q40.43 |
| TIMPPS07 | Jobber and the address books | build | The profiles, their fixtures passing | opus, medium | opus, medium | Q40.43 |
| TIMPPS08 | The check | build | Q40.44, the twenty tables that must match nothing | opus, medium | opus, medium | Q40.44, Q40.45 |
| TIMPPS09 | Harden | harden | An agent that did not see the work compares each profile with the vendor's public description of its export and lists what is missing or wrong; repairs with a test each | opus, high | opus, high | Q40.40 to Q40.45 |
| TIMPPS10 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; KIMP1a and `pnpm kpi:k6 --gate` in the report; the lines of Q40.46 | sonnet, medium | sonnet, medium | all |

Order: as numbered.
