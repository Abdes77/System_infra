# TIMPPS05 · The profiles of HubSpot and Pipedrive

## Outcome

The first two profiles as data, and the test every profile goes through from now on: whoever changes one later gets a red test when it no longer fits the template, takes another system's file for its own, or loses a column unseen. (Q40.43, Q40.44)

## Read

- `autobuild/SPEC.md` Q40.43, Q40.44; `autobuild/steps/TIMPP-DETAILS.md` A to D (B4 to B7, D and "The README" are the contract)
- `docs/design/part-40-vendors/hubspot.md` 2.2 to 2.4, 5.1 to 5.3; `docs/design/part-40-vendors/pipedrive.md` "Column headers", 5
- `packages/intake/src/profile.ts`, `profile-match.ts`; `planIssues` and `loadOrder` in `packages/intake/src/plan.ts`; `tools/seed/template-intake.ts`, `tools/seed/crm-new-fields.ts`
- `templates/crm/intake/fixtures/types.ts`, `index.ts`; the header lines of the files under `fixtures/files/hubspot-*` and `pipedrive-en`; `packages/intake/test/fixtures/index.ts` (`FIXTURES`, `toTable`), not the tables themselves

## Owns

- templates/crm/intake/profiles/hubspot.json, profiles/pipedrive.json; tools/seed/profile-issues.ts, tools/seed/crm-profiles.test.ts (new)
- templates/crm/intake/README.md: sections `## hubspot`, `## pipedrive`; docs/DECISIONS.md (added lines)

## Do not change

- The fixtures, `tools/seed/crm-exports.test.ts`, the scorer, `crm-new-fields.ts`: they are the measure (TIMPP-DETAILS A "A wrong fixture or test"). `concepts.json`, `packages/**`.

## Interfaces

- `tools/seed/profile-issues.ts`: `profileIssues(profile, targets): string[]`. It fills the open values (B3) with valid ones, builds plans of all the profile's objects with the group ids as columns, **one plan for each alternative** (B6: several fields with one `to` never stand in one plan), and gives what `planIssues` calls an error, plus: a new field not in `NEW_FIELDS` with that type; an override
  (B7) on a field that is no choice or with an option that does not exist; a file name that is not the id. Reuse `planIssues`; write no second check of fields and options.
- `tools/seed/crm-profiles.test.ts` loops over **whatever profile files exist**, and over every export of `EXPORTS` whose profile file exists, so later steps add files, not tests. Titles:
  - `static: <profile>` (`profileIssues` is empty); `owner: <profile>` (every group with an alias of an owner, author or assignee, English or Swedish, fills the template's user field and `ownerId`, or is `duplicate` in the README);
  - `readme: <profile>`: every group stands in the README table with `goes to` and `from`; what it says of fields equals the profile; each group without a field has one of the four reasons of B4; each left-out table its reason; `Limits:` has only the keys of D, and `row-filter`, `missing-required`, `ids-joined`, `split-parent` where D names them for this system; the sentence is there;
  - `recognise: <export>` (`matchProfile` with **all** profiles on the tables' names and headers: the right profile, each table its `profileTable`, those with `null` not named); `columns: <export>` (each fixture column with a `to` is filled into exactly those keys from the group its header belongs to, and no column with `to: null` into a key of the template or of `NEW_FIELDS`; at least 95 % per export, each miss printed);
  - `apart: <profile>` (tried alone against **each single table** of every export: its own tables and no other's); `subset: <profile>` (an export with only the required columns is still recognised, one without each single required column is not);
  - `none: …` (2: no profile recognises any table of `FIXTURES`, at least twenty, asserted, one by one and all together; nor a bare list `Name, Email, Phone, City, Company` in English and in Swedish);
  - `broken: …` (9 damaged copies of a good profile, one fault each: a type, a field, an option that does not exist; an alias twice; a wrong transform; a reference to a missing table; a reference cycle; a new field with a template field's key; an override to an option that does not exist), each found and named: proof that the check can fail.
- **Aliases:** the names of the note for this column first; the Swedish ones after the English. More aliases only when you are sure the vendor uses them, marked `memory` in the README.
- **Required groups:** few (two to five a table) and telling. An export of these systems has the columns the customer picked, so require only what nearly every export has and no other system's has together. A bare `name, email, phone` must not be enough.
- Stages and industry: equal labels, won and lost, nothing else (D). Pipedrive: `deal status` overrides `stage`; open and deleted give no option of their own.

**Report:** the table `column | from the notes (section) | from memory` for both profiles under the heading `## Column names`, the sentence `No real export file was available.`, `Limits:` and `Fixture findings:` (or "none").

## Done when

- `pnpm verify` exits 0 (run by you as TIMPP-DETAILS A says; the report has `Verify: exit 0`; it also covers the fixture steps before)
- `crm-profiles.test.ts` passes: `static:`, `owner:`, `readme:`, `apart:`, `subset:` for both profiles, `recognise:` and `columns:` for `hubspot-en`, `hubspot-sv`, `pipedrive-en`, 2 `none:`, 9 `broken:`
- at most three rounds of repair, then `STATUS: BLOCKED` with the misses by cause

## Out of scope

- Applying the plans (TIMPPS02b, TIMPPS08b); that every system has its profile (TIMPPS07a).
