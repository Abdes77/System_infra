# TIMPPS04c · Fixture exports: Jobber and the address books

## Outcome

Jobber's client file and the CSV exports of Google Contacts and Outlook get fixtures and expected values in the frame of TIMPPS04a1. (Q40.45)

## Read

- `autobuild/steps/TIMPP-DETAILS.md` A, B4, B6, D, E, G; `jobber`, `google-contacts` and `outlook-contacts` in `autobuild/steps/timpp-noted.json`: each column with the keys it fills
- `templates/crm/intake/fixtures/types.ts`, `index.ts`, `make/frame.ts` (the helpers of every maker), `make/hubspot.ts`; `tools/seed/crm-exports.test.ts`; `templates/crm/intake/README.md`
- `docs/design/part-40-vendors/jobber.md` 2.2, 2.3 (client file), 2.4, 5.1, 5.2
- `docs/design/part-40-vendors/google-contacts.md` 2.3 to 2.7, 5; `docs/design/part-40-vendors/outlook-contacts.md` 2.2 to 2.4, 5

## Owns

- templates/crm/intake/fixtures/make/jobber.ts, make/google-contacts.ts, make/outlook-contacts.ts, their folders under files/ and expected/, one line each in index.ts; added people in make/people.ts
- templates/crm/intake/README.md section "Fixtures" (added lines); docs/DECISIONS.md (added lines)

## Do not change

- The fixtures written before, `types.ts`, `tools/**` (TIMPP-DETAILS A "A wrong fixture or test"); `packages/**`; the list and its checker in `autobuild/steps`.

## Interfaces

- **Every column of the list** without a condition stands in at least one export of its system, with the `to` of the list; the bullets below say what the cells hold. The two classic Outlook exports have all 92 columns, the web one its 61. A column nearly nobody fills (`Telex`, `Mileage`) needs one filled cell.
- Exports: `jobber`; `google-contacts-new`, `google-contacts-old`, `google-contacts-outlook` (Google's Outlook form, `profile: 'outlook-contacts'`); `outlook-contacts-en`, `outlook-contacts-sv` (classic, 92 columns, the Swedish one in Windows-1252 with the note's Swedish headers) and `outlook-contacts-web` (61 columns). Each is one table.
- Jobber: one client on two rows with two properties (both marked `limit: 'client-rows'`), a company client without a last name (`missingRequired`), two `CFT[…]` columns (`to: null`, `own: true`), `J-ID` with an empty property part, several e-mails or phones in one cell with the issue code they must give, the address joined into `address`, the billing address into `billing_address`.
- Address books: a one-word name, a contact with only a company (both `missingRequired` where the last name is empty), an Exchange address (`/o=…`, expected `invalid_email`), categories with `;`, ` ::: ` in `Labels` (expected as text in `labels`), middle names joined to the first name, the work address as `address` (its parts joined with a comma and a space), private and other rows in Outlook
  (`private` true and false).
- `phone`, `mobile_phone` and the named others are those of the table in TIMPP-DETAILS D; the remaining telephone and fax columns fill what the list says, most of them `more_phones`, a text joined from the filled cells. A telephone number there is written as in the cell, and only from the numbers set aside.
- In Google's Outlook form `Business Address`, `Home Address` and `Other Address` hold the whole address beside its parts: `to: null` (`alternative`); the parts fill the field. In the Google CSV the `Formatted` address fills the field and its parts are the alternative.

## Done when

- typecheck, lint and check pass (`node tools/verify.mjs --only …`); no full verify in this step (`pnpm verify` runs in a later step and must then exit 0)
- `pnpm exec tsx autobuild/steps/timpp-noted.ts fixtures jobber google-contacts outlook-contacts` exits 0
- `crm-exports.test.ts` passes unchanged with its five titles for each of the seven exports, and the earlier ones
- `crm-exports-run.test.ts` passes unchanged with `1a read:` for each of the seven: the real reader gives the generator's tables, the Windows-1252 file included
- the README names every header that came from memory; all written files together stay under 2 MB; the earlier written files are byte for byte the same

## Out of scope

- Profiles (TIMPPS07a); the vCard file (TIMPPS07b); Jobber's reports (quotes, jobs, invoices).
