# TIMPPS09a · Vendor facts: what is missing or wrong in the profiles

This step waits for no other track.

## Outcome

You did not see this work. You compare each profile with what is known of the vendor's export, list what is missing or wrong, and repair it, so that the later steps measure the right thing. (Q40.43, Q40.44)

## Read

- `autobuild/SPEC.md` Q40.43; `autobuild/steps/TIMPP-DETAILS.md` A, B, D; `templates/crm/intake/README.md`
- all of `templates/crm/intake/profiles/` and `concepts.json` and, for each profile, sections 2 and 5 of its note in `docs/design/part-40-vendors/`
- the titles in `tools/seed/crm-profiles.test.ts`

## Owns

- templates/crm/intake/profiles/*.json, concepts.json, README.md; docs/DECISIONS.md (added lines)

## Do not change

- The fixtures, `tools/**`, `packages/**`: what is wrong there is a line under `Fixture findings:` for your reviewer (TIMPP-DETAILS A).

## Interfaces

- **The vendors' sites cannot be reached from here.** You compare with the notes and with your own knowledge; what comes from your knowledge is marked `memory` in the README and added only as a further alias, never in place of a name from the notes.
- Look at: standard columns the notes list and the profile neither maps nor names; aliases that mean two things; a column mapped to a field of another meaning (a form of address as a job title, a mobile number as the main one); a stage word mapped by guess; a sale that could end in won or lost wrongly; an owner column without `ownerId`; private data mapped without need, or not left
  out; opt-outs lost without a word; a group without a field whose reason is not true; tables of the export that would come in as people or companies (users, vendors, campaign members) and are not left out; dates whose usual form the vendor takes from the user's settings; required groups an ordinary export lacks, or that another CRM's file has too (test it in your head with systems we have no
  profile for).
- Table `profile | missing | wrong | done` in the report, a line for every profile, also when nothing was found. A finding that needs a change of the plan format or of a fixture is not repaired: `For the chain session:` or `Fixture findings:`.

## Done when

- typecheck, lint and check pass (`node tools/verify.mjs --only …`); no full verify in this step (`pnpm verify` runs in TIMPPS02b and must then exit 0)
- `crm-profiles.test.ts` and `template-intake.test.ts` pass unchanged with every title they had
- the report has the table, `Repaired:`, `Fixture findings:` and `For the chain session:` (or "none")

## Out of scope

- Hostile input (TIMPPS09b); new systems; the vCard profile (your reading of `apple-icloud-contacts.md` 5 may go into the report for TIMPPS07b).
