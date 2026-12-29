STATUS: DONE

# TIMPPS05 · The profiles of HubSpot and Pipedrive, and the test of every profile

New: `templates/crm/intake/profiles/hubspot.json` (5 tables with records, 4 left out), `profiles/pipedrive.json` (5 and 1), `tools/seed/profile-issues.ts`, `tools/seed/crm-profiles.test.ts`; sections `## hubspot` and `## pipedrive` in `templates/crm/intake/README.md`; seven lines in `docs/DECISIONS.md`.

## Done when

**`pnpm verify` exits 0.** Run once in the background after the last change of code, profiles, README and DECISIONS; the last line of `.tmp/timpp-verify.log` is `exit 0`.

Verify: exit 0
Verify time: 1633 s

**`pnpm exec tsx autobuild/steps/timpp-noted.ts profiles hubspot pipedrive` exits 0.** Output: `profiles hubspot pipedrive: every noted column is there`.

**`crm-profiles.test.ts` and `crm-exports-run.test.ts` pass.** The step's first check (the vitest run with its counted titles) exits 0: `281 tests, every label counted`. Passed titles: `static:` 2, `owner:` 2, `readme:` 2, `named:` 2, `apart:` 2, `subset:` 2, `recognise:` 3, `columns:` 3, `none:` 3, `labels:` 1, `broken:` 35 (15 in the new file, the nine of the brief among them; 20 in `crm-exports.test.ts`), `1a recognised:`, `1a rows:`, `1a columns:`, `1a plan:`, `left out:` 3 each, `1a read:` 13. The checks for types, the browser bundle, vendor words in the package and the files exit 0 too.

**At most three rounds of repair.** Both profiles met every target of KIMP1a in the first run. One repair of a profile followed, found by `subset:`: a table of HubSpot line items without `Quantity` was taken for products, so products now need `Product type` instead of `Unit cost`.

KIMP1a: (`pnpm exec tsx tools/kpi/crm-exports.ts --print`)

    hubspot: recognised 100 % (10 of 10), wrong 0, rows 100 % (387 of 387), columns 100 % (123 of 123): met
    pipedrive: recognised 100 % (5 of 5), wrong 0, rows 100 % (220 of 220), columns 100 % (47 of 47): met

The figures say that the profiles agree with our own invented files, whose headers come from the same notes and memory. They do not show that a real export is recognised.

Limits:

- `hubspot`: ids-joined 4 rows; missing required 18 rows (last_name 6, name 6, stage 2, title 4). Named in the README: ids-joined, split-parent, missing-required, currency.
- `pipedrive`: no row marked; missing required 8 rows (last_name 2, name 3, title 2, body 1). Named in the README: split-parent, missing-required, currency.
- An export of HubSpot with every header in Swedish is recognised for contacts alone: the notes know no Swedish name of the other tables' required columns, and none was made up.
- The headers of Pipedrive's activities and notes, and the owner and address columns its people and organizations are recognised by, are from memory. If one differs in a real export, that table goes to the rules.

Repaired: none (`profile-plan.ts` and `crm-exports-run.ts` showed no fault and are unchanged).

Fixture findings: none.

Deviations:

- `groupHeaders` is not exported by `@erp/intake`, so the test imports it from `packages/intake/src/profile-match.ts`; the index is protected.
- The README also got a short section `## Profiles` before the two of the brief: it states the form that the test reads, for the steps that add profiles.
- More tests than asked: `labels:` (TIMPP-DETAILS D, one key has one label in every profile), five more damaged profiles and one damaged README under `broken:`.
- Pipedrive's `Deal - Title` in activities and notes is a second choice for the link to the deal (B6), used only without `Deal - ID`; the fixtures' README calls it a duplicate, which holds where the id is there.
- `Limits:` names the keys D gives; which ones a system must name the test reads from the profile and its exports, because D has no list by system.

Use of existing code (rule 14): nothing generic was built, so nothing was searched; the checks reuse `planIssues`, `profileSchema`, `matchProfile`, `planFromProfile` and the run of TIMPPS08a.

UI deferred (rule 16): none.

Skipped: none. No live check belongs to this step.

## Column names

No real export file was available. A name marked [M] in the notes is from a third party or from memory there. Of the tables left out, HubSpot's product and line item headers are in `hubspot.md` 2.3; those of its tickets and quotes and of Pipedrive's products are from memory.

| Table | Column | From the notes (section) | From memory |
| --- | --- | --- | --- |
| hubspot contacts | `Record ID` | `Record ID`, `Post-ID`: `hubspot.md` 2.3 | |
| hubspot contacts | `First name` | `First name`, `Förnamn`: `hubspot.md` 2.3 | |
| hubspot contacts | `Last name` | `Last name`, `Efternamn`: `hubspot.md` 2.3 | |
| hubspot contacts | `Email` | `Email`, `E-post`: `hubspot.md` 2.3 | |
| hubspot contacts | `Phone number` | `Phone number`, `Telefonnummer`: `hubspot.md` 2.3 | |
| hubspot contacts | `Mobile phone number` | `hubspot.md` 2.3 | |
| hubspot contacts | `Job title` | `Job title`, `Jobbtitel`: `hubspot.md` 2.3 | |
| hubspot contacts | `Company name` | `Company name`, `Företagsnamn`: `hubspot.md` 2.3 | |
| hubspot contacts | `Contact owner` | `Contact owner`, `Kontaktägare`: `hubspot.md` 2.3 | |
| hubspot contacts | `Lifecycle stage` | `hubspot.md` 2.3 | |
| hubspot contacts | `Lead status` | | `Lead status` |
| hubspot contacts | `Street address` | `hubspot.md` 2.3 | |
| hubspot contacts | `City` | `hubspot.md` 2.3 | |
| hubspot contacts | `State/Region` | | `State/Region` |
| hubspot contacts | `Postal code` | `hubspot.md` 2.3 | |
| hubspot contacts | `Country/Region` | `hubspot.md` 2.3 | |
| hubspot contacts | `Stängningsdatum` | `Stängningsdatum`: `hubspot.md` 2.3 | `Close date` |
| hubspot contacts | `Last contacted` | | `Last contacted` |
| hubspot contacts | `Associated Company IDs` | `hubspot.md` 2.3, marked [M] | |
| hubspot contacts | `Associated Company` | `hubspot.md` 2.3, marked [M] | |
| hubspot contacts | `Create date` | `hubspot.md` 2.3 | |
| hubspot companies | `Record ID` | `Record ID`, `Post-ID`: `hubspot.md` 2.3 | |
| hubspot companies | `Company name` | `hubspot.md` 2.3 | |
| hubspot companies | `Website URL` | `hubspot.md` 2.3 | |
| hubspot companies | `Company domain name` | `hubspot.md` 2.3 | |
| hubspot companies | `Phone number` | `hubspot.md` 2.3 | |
| hubspot companies | `Industry` | `hubspot.md` 2.3 | |
| hubspot companies | `Number of employees` | `hubspot.md` 2.3 | |
| hubspot companies | `Employee range` | `hubspot.md` 2.3 | |
| hubspot companies | `Annual revenue` | `hubspot.md` 2.3 | |
| hubspot companies | `Street address` | `hubspot.md` 2.3 | |
| hubspot companies | `Street address 2` | `hubspot.md` 2.3 | |
| hubspot companies | `City` | `hubspot.md` 2.3 | |
| hubspot companies | `State/Region` | | `State/Region` |
| hubspot companies | `Postal code` | `hubspot.md` 2.3 | |
| hubspot companies | `Country/Region` | `hubspot.md` 2.3 | |
| hubspot companies | `Description` | `hubspot.md` 2.3 | |
| hubspot companies | `Owner` | `Owner`, `Company owner`: `hubspot.md` 2.3; `Company owner` marked [M] | |
| hubspot companies | `Create date` | `hubspot.md` 2.3 | |
| hubspot deals | `Record ID` | `Record ID`, `Post-ID`: `hubspot.md` 2.3 | |
| hubspot deals | `Deal name` | `hubspot.md` 2.3 | |
| hubspot deals | `Deal stage` | `hubspot.md` 2.3 | |
| hubspot deals | `Pipeline` | `hubspot.md` 2.3 | |
| hubspot deals | `Amount` | `Amount`, `Belopp`: `hubspot.md` 2.3 | |
| hubspot deals | `Currency` | | `Currency`, `Currency code`, `Currency ISO code`, `Valuta` |
| hubspot deals | `Close date` | `hubspot.md` 2.3 | |
| hubspot deals | `Deal owner` | `hubspot.md` 2.3 | |
| hubspot deals | `Closed lost reason` | `hubspot.md` 2.3 | |
| hubspot deals | `Deal description` | | `Deal description` |
| hubspot deals | `Deal type` | | `Deal type` |
| hubspot deals | `Associated Company IDs` | `hubspot.md` 2.3, marked [M] | |
| hubspot deals | `Associated Contact IDs` | | `Associated Contact IDs` |
| hubspot deals | `Associated Company` | `hubspot.md` 2.3, marked [M] | |
| hubspot deals | `Associated Contact` | | `Associated Contact` |
| hubspot deals | `Deal probability` | `hubspot.md` 2.3 | |
| hubspot deals | `Create date` | `hubspot.md` 2.3 | |
| hubspot leads | `Record ID` | `Record ID`, `Post-ID`: `hubspot.md` 2.3 | |
| hubspot leads | `Lead Name` | `hubspot.md` 2.3 | |
| hubspot leads | `Lead Owner` | `hubspot.md` 2.3 | |
| hubspot leads | `Lead Pipeline` | `hubspot.md` 2.3 | |
| hubspot leads | `Lead Pipeline Stage` | `hubspot.md` 2.3 | |
| hubspot leads | `Lead Label` | `hubspot.md` 2.3 | |
| hubspot leads | `Lead Type` | `hubspot.md` 2.3 | |
| hubspot leads | `Create date` | `hubspot.md` 2.3 | |
| hubspot tasks | `Record ID` | `Record ID`, `Post-ID`: `hubspot.md` 2.3 | |
| hubspot tasks | `Task title` | `hubspot.md` 2.3 | |
| hubspot tasks | `Due date` | `hubspot.md` 2.3 | |
| hubspot tasks | `Assigned to` | | `Assigned to` |
| hubspot tasks | `Priority` | | `Priority` |
| hubspot tasks | `Task notes` | | `Task notes` |
| hubspot tasks | `Task status` | | `Task status` |
| hubspot tasks | `Task type` | | `Task type` |
| hubspot tasks | `Associated Company IDs` | `hubspot.md` 2.3, marked [M] | |
| hubspot tasks | `Associated Contact IDs` | | `Associated Contact IDs` |
| hubspot tasks | `Associated Deal IDs` | | `Associated Deal IDs` |
| hubspot tasks | `Associated Company` | `hubspot.md` 2.3, marked [M] | |
| hubspot tasks | `Associated Contact` | | `Associated Contact` |
| hubspot tasks | `Associated Deal` | | `Associated Deal` |
| hubspot tasks | `Create date` | `hubspot.md` 2.3 | |
| pipedrive people | `Person - ID` | | `Person - ID` |
| pipedrive people | `Person - Name` | `pipedrive.md` "Column headers", marked [M] | |
| pipedrive people | `Person - Email` | `pipedrive.md` "Column headers", marked [M] | |
| pipedrive people | `Person - Email - Work` | `pipedrive.md` "Column headers", marked [M] | |
| pipedrive people | `Person - Phone` | `pipedrive.md` "Column headers", marked [M] | |
| pipedrive people | `Person - Phone - Work` | | `Person - Phone - Work` |
| pipedrive people | `Person - Phone - Mobile` | | `Person - Phone - Mobile` |
| pipedrive people | `Person - Organization` | `pipedrive.md` "Column headers", marked [M] | |
| pipedrive people | `Person - Label` | `pipedrive.md` "Column headers", marked [M] | |
| pipedrive people | `Person - Owner` | | `Person - Owner` |
| pipedrive organizations | `Organization - ID` | | `Organization - ID` |
| pipedrive organizations | `Organization - Name` | `pipedrive.md` "Column headers", marked [M] | |
| pipedrive organizations | `Organization - Address` | | `Organization - Address` |
| pipedrive organizations | `Organization - Label` | | `Organization - Label` |
| pipedrive organizations | `Organization - Owner` | | `Organization - Owner` |
| pipedrive deals | `Deal - ID` | `pipedrive.md` "Column headers", marked [M] | |
| pipedrive deals | `Deal - Title` | `pipedrive.md` "Column headers", marked [M] | |
| pipedrive deals | `Deal - Value` | `pipedrive.md` "Column headers", marked [M] | |
| pipedrive deals | `Deal - Currency` | `Deal - Currency`: `pipedrive.md` "Column headers", marked [M] | `Currency`, `Currency code`, `Currency ISO code` |
| pipedrive deals | `Deal - Pipeline` | `pipedrive.md` "Column headers", marked [M] | |
| pipedrive deals | `Deal - Stage` | `pipedrive.md` "Column headers", marked [M] | |
| pipedrive deals | `Deal - Status` | `pipedrive.md` "Column headers", marked [M] | |
| pipedrive deals | `Deal - Owner` | `pipedrive.md` "Column headers", marked [M] | |
| pipedrive deals | `Deal - Won time` | `pipedrive.md` "Column headers", marked [M] | |
| pipedrive deals | `Deal - Lost time` | | `Deal - Lost time` |
| pipedrive deals | `Deal - Lost reason` | | `Deal - Lost reason` |
| pipedrive deals | `Deal - Label` | | `Deal - Label` |
| pipedrive deals | `Deal - Expected close date` | `pipedrive.md` "Column headers", marked [M] | |
| pipedrive deals | `Deal - Source Channel` | `pipedrive.md` "Column headers", marked [M] | |
| pipedrive deals | `Organization - Name` | `pipedrive.md` "Column headers", marked [M] | |
| pipedrive deals | `Person - Name` | `pipedrive.md` "Column headers", marked [M] | |
| pipedrive deals | `Deal - Add time` | `pipedrive.md` "Column headers", marked [M] | |
| pipedrive activities | `Activity - ID` | | `Activity - ID` |
| pipedrive activities | `Activity - Subject` | | `Activity - Subject` |
| pipedrive activities | `Activity - Type` | | `Activity - Type` |
| pipedrive activities | `Activity - Due date` | | `Activity - Due date` |
| pipedrive activities | `Activity - Done` | | `Activity - Done` |
| pipedrive activities | `Activity - Marked as done time` | | `Activity - Marked as done time` |
| pipedrive activities | `Activity - Assigned to user` | | `Activity - Assigned to user` |
| pipedrive activities | `Activity - Priority` | | `Activity - Priority` |
| pipedrive activities | `Activity - Note` | | `Activity - Note` |
| pipedrive activities | `Deal - ID` | | `Deal - ID` |
| pipedrive activities | `Deal - Title` | | `Deal - Title` |
| pipedrive activities | `Organization - Name` | | `Organization - Name` |
| pipedrive activities | `Person - Name` | | `Person - Name` |
| pipedrive activities | `Activity - Duration` | | `Activity - Duration` |
| pipedrive activities | `Activity - Add time` | | `Activity - Add time` |
| pipedrive notes | `Note - ID` | | `Note - ID` |
| pipedrive notes | `Note - Content` | | `Note - Content` |
| pipedrive notes | `Note - User` | | `Note - User` |
| pipedrive notes | `Deal - ID` | | `Deal - ID` |
| pipedrive notes | `Deal - Title` | | `Deal - Title` |
| pipedrive notes | `Organization - Name` | | `Organization - Name` |
| pipedrive notes | `Person - Name` | | `Person - Name` |
| pipedrive notes | `Note - Add time` | | `Note - Add time` |
