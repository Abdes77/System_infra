# TIMPPS05 · The profiles of HubSpot and Pipedrive

## Outcome

The first two profiles as data, and the test every profile goes through from now on: whoever changes one later gets a red test when it no longer fits the template, takes another system's file for its own, or loses a column unseen. Both systems reach KIMP1a at once: recognised, planned and applied. (Q40.43, Q40.44, Q40.45)

## Read

- `autobuild/SPEC.md` Q40.43, Q40.44; `autobuild/steps/TIMPP-DETAILS.md` A to G (B4 to B7, D and "The README" are the contract); `hubspot` and `pipedrive` in `autobuild/steps/timpp-noted.json`: every column, its names and what it fills
- `docs/design/part-40-vendors/hubspot.md` 2.2 to 2.4, 5.1 to 5.3; `docs/design/part-40-vendors/pipedrive.md` "Column headers", 5
- `packages/intake/src/profile.ts`, `profile-match.ts`; `planIssues` and `loadOrder` in `packages/intake/src/plan.ts`; the rules in `autobuild/steps/TIMPPS02b.md`; `tools/seed/template-intake.ts`, `crm-new-fields.ts`, `crm-exports-run.ts`
- `templates/crm/intake/fixtures/types.ts`, `index.ts`; the header lines of the files under `fixtures/files/hubspot-*` and `pipedrive-en`; `packages/intake/test/fixtures/index.ts` (`FIXTURES`, `HELD_OUT`, `toTable`) and `fixtures/fresh/index.ts` (`FRESH`), **not the tables themselves**

## Owns

- templates/crm/intake/profiles/hubspot.json, profiles/pipedrive.json; tools/seed/profile-issues.ts, tools/seed/crm-profiles.test.ts (new)
- packages/intake/src/profile-plan.ts with an added case in test/profile-plan.test.ts, and tools/seed/crm-exports-run.ts with one in crm-exports-run.test.ts: only to repair a fault the real profiles show, named in the report under `Repaired:`
- templates/crm/intake/README.md: sections `## hubspot`, `## pipedrive`; docs/DECISIONS.md (added lines)

## Do not change

- The fixtures, `tools/seed/crm-exports.test.ts`, the scorer, `crm-new-fields.ts`, `autobuild/steps/timpp-noted.*`: they are the measure (TIMPP-DETAILS A "A wrong fixture or test"). `concepts.json`, every other file of `packages/**`. No existing test is loosened.

## Interfaces

- `tools/seed/profile-issues.ts`: `profileIssues(profile, targets): string[]`. It fills the open values (B3) with valid ones, builds plans of all the profile's objects with the group ids as columns, **one plan for each alternative** (B6: several fields with one `to` never stand in one plan), and gives what `planIssues` calls an error, plus: a new field not in `NEW_FIELDS` with that type, or a new reference to another type than `NEW_REFERENCES` says; an override
  (B7) on a field that is no choice or with an option that does not exist; a file name that is not the id (`readIntake` refuses that already). Reuse `planIssues`; write no second check of fields and options.
- `tools/seed/crm-profiles.test.ts` loops over **whatever profile files exist**, and over every export of `EXPORTS` whose profile file exists, so later steps add files, not tests. Titles:
  - `static: <profile>` (`profileIssues` is empty); `owner: <profile>` (every group with an alias of an owner, author or assignee, English or Swedish, fills the template's user field and `ownerId`, or is `duplicate` in the README);
  - `readme: <profile>`: every group stands in the README table with `goes to` and `from`; what it says of fields equals the profile; each group without a field has one of the four reasons of B4; each left-out table its reason; `Limits:` has only the keys of D, and `row-filter`, `missing-required`, `ids-joined`, `split-parent` where D names them for this system; the sentence is there;
  - `recognise: <export>` (`matchProfile` with **all** profiles on the tables' names and headers: the right profile, each table its `profileTable`, those with `null` not named); `columns: <export>` (each fixture column with a `to` is filled into exactly those keys from the group its header belongs to, and no column with `to: null` into a key of the template or of `NEW_FIELDS`; at least 95 % per export, each miss printed);
  - `named: <profile>` (every column of the fixtures' tables that give records is an alias of the table that recognises it, but for those marked `own`; none of those is: what is known is never left to the rules);
  - `apart: <profile>` (tried alone against **each single table** of every export: its own tables and no other's); `subset: <profile>` (an export with only the required columns is still recognised, one without each single required column is not);
  - `none: …` (3; **a profile that matches the wrong system is worse than none**: no profile recognises any table of `FIXTURES` or `FRESH`, at least twenty, asserted, one by one and all together, where a failure names a held-out or fresh table only as such, never its id or headers; nor a bare list `Name, Email, Phone, City, Company` in English and
    in Swedish; nor eight lists you write as a CRM we have no profile for would export them, English and Swedish: persons, organisations, sales, tasks, each with 8 to 15 usual headers such as `ID`, `Owner`, `Created`, `Stage`, `Close date`, `Lead source`);
  - `broken: …` (9 damaged copies of a good profile, one fault each: a type, a field, an option that does not exist; an alias twice; a wrong transform; a reference to a missing table; a reference cycle; a new field with a template field's key; an override to an option that does not exist), each found and named: proof that the check can fail.
- **Every column of the list is a group**, with all its names there, English first, and fills what the list says or has its reason. `Owner` and `Company owner` are one group.
- **Aliases:** the names of the note for this column first; the Swedish ones after the English. More aliases only when you are sure the vendor uses them, marked `memory` in the README.
- **Required groups:** few (two to five a table) and telling. An export of these systems has the columns the customer picked, so require only what nearly every export has and no other system's has together. A bare `name, email, phone` must not be enough. The many optional groups never make a table fit; they only decide between tables that fit.
- Stages and industry: equal labels, won and lost, nothing else (D). Pipedrive: `deal status` overrides `stage`; open and deleted give no option of their own.

**Report:** the table `column | from the notes (section) | from memory` for both profiles under the heading `## Column names`, the sentence `No real export file was available.`, `KIMP1a:` with the line of each of the two systems from `pnpm exec tsx tools/kpi/crm-exports.ts --print`, `Limits:`, `Repaired:` and `Fixture findings:` (or "none").

## Done when

- `pnpm verify` exits 0 (run by you as TIMPP-DETAILS A says; the report has `Verify: exit 0`; it also covers the fixture steps before)
- `pnpm exec tsx autobuild/steps/timpp-noted.ts profiles hubspot pipedrive` exits 0
- `crm-profiles.test.ts` passes: `static:`, `owner:`, `readme:`, `named:`, `apart:`, `subset:` for both profiles, `recognise:` and `columns:` for `hubspot-en`, `hubspot-sv`, `pipedrive-en`, 3 `none:`, 9 `broken:`
- `crm-exports-run.test.ts` passes with `1a read:`, `1a recognised:`, `1a rows:`, `1a columns:`, `1a plan:` and `left out:` for the three exports
- at most three rounds of repair, then `STATUS: BLOCKED` with the misses by cause

## Out of scope

- Writing the reading into the log (TIMPPS10); that every system has its profile (TIMPPS07a).
