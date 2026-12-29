# TIMPPS07a · The profiles of Jobber, Google Contacts and Outlook; all profiles together

## Outcome

Jobber's client file and the two address books that export CSV have profiles that pass the test of TIMPPS05 and reach the figures of KIMP1a at once, and every system of the spec but the vCard has its profile. (Q40.43, Q40.44, Q40.45)

## Read

- `autobuild/SPEC.md` Q40.43 to Q40.45; `autobuild/steps/TIMPP-DETAILS.md` A to D, G; `jobber`, `google-contacts` and `outlook-contacts` in `autobuild/steps/timpp-noted.json`: every column, its names and what it fills. **It is the contract of the mapping**
- `docs/design/part-40-vendors/jobber.md` 2.3 (client file), 5.1, 5.2; `google-contacts.md` 2.3 to 2.7, 5; `outlook-contacts.md` 2.2 to 2.4, 5 (same folder)
- `templates/crm/intake/profiles/hubspot.json` and its README section (the shape); `tools/seed/crm-profiles.test.ts`
- at the end: the briefs of TIMPPS09a, 07b, 08b, 09b and 10

## Owns

- templates/crm/intake/profiles/jobber.json, profiles/google-contacts.json, profiles/outlook-contacts.json; README.md sections `## jobber`, `## google-contacts`, `## outlook-contacts`; tools/seed/crm-profiles.test.ts (the added `complete:` titles only); docs/DECISIONS.md (added lines)

## Do not change

- The fixtures, the other files of `tools/`, the other profiles, `packages/**`, `autobuild/steps/timpp-noted.*` (TIMPP-DETAILS A "A wrong fixture or test" and "A fault in `profile-plan.ts`"). No existing test is loosened.

## Interfaces

- **Jobber:** `kind: 'field_service'`; the id group is `j id` (both spellings normalize to it); `Zip code`/`Postal Code`, `State`/`Province` as aliases; the service address joined with `, ` into `address`, the billing address into `billing_address`; `Is Company?` → `is_company`; `Company Name` → `company_name`.
- **Google:** `kind: 'address_book'`; two tables, one per header set; the import template's spellings (`Email n - …`, `Organisation …`) as aliases; the numbered groups as far as the list goes; the address from `Formatted`, else from its parts (alternatives); no Swedish aliases (note 2.7). No column holds an id: no `sourceId`.
- **Outlook:** `contacts-classic` with the note's Swedish names, `contacts-web`; `Business Country` and `Business Country/Region`; `Title` is a form of address and never `job_title`; `Private` → `private`; Google's Outlook form is recognised as classic.
- **All columns, not only the usual ones:** the 92 and 61 of Outlook, the numbered groups of Google. Most fill a new field only when somebody used the column (TIMPPS02b, rule 5); what is private has the reason `private`.
- The three address books have headers in common (`First Name`, `Last Name`, `Notes`): the required groups must tell them apart, and from the other profiles' files. The more optional groups two profiles share, the more the required ones must decide.
- Added to `crm-profiles.test.ts`: `complete: exports` (every export of `EXPORTS` has its profile file) and `complete: profiles` (every profile file has an export and a README section; the seven systems are all there).
- **As the integrating step** you read the later briefs against the code as it is and write `Plan changes needed:` (each step with the correction, or "none"). The house has no check of template data in `tools/checks` (look once more; if there is one now, name it): the test is the check.

**Report:** as TIMPPS05 (`## Column names`, the sentence, `KIMP1a:` for all seven systems, `Limits:`, `Fixture findings:`), a table profile × (own tables recognised, others' recognised, columns right %) and `Plan changes needed:`.

## Done when

- `pnpm verify` exits 0 (TIMPP-DETAILS A; the report has `Verify: exit 0`)
- `pnpm exec tsx autobuild/steps/timpp-noted.ts profiles jobber google-contacts outlook-contacts` exits 0
- `crm-profiles.test.ts` passes: `static:`, `owner:`, `readme:`, `named:`, `apart:`, `subset:` for all seven profiles, `recognise:` and `columns:` for all thirteen exports (`outlook-contacts-web-sv` included), 2 `complete:`, 3 `none:`, 9 `broken:`
- `crm-exports-run.test.ts` passes unchanged with `1a recognised:`, `1a rows:`, `1a columns:`, `1a plan:` and `left out:` for all thirteen exports, and `1a read:` for all thirteen, the two zips included
- at most three rounds of repair, then `STATUS: BLOCKED` with the misses by cause

## Out of scope

- The vCard profile (TIMPPS07b); making companies or notes out of an address book's columns (one table gives one kind of record).
