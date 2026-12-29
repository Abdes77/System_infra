STATUS: DONE

# TIMPPS07a · The profiles of Jobber, Google Contacts and Outlook; all profiles together

New: `templates/crm/intake/profiles/jobber.json` (1 table), `profiles/google-contacts.json` (2), `profiles/outlook-contacts.json` (2); sections `## jobber`, `## google-contacts` and `## outlook-contacts` in `templates/crm/intake/README.md`; two titles `complete:` in `tools/seed/crm-profiles.test.ts`; six lines in `docs/DECISIONS.md`. No fixture, package or other profile changed, no existing test changed.

## Done when

**`pnpm verify` exits 0.** Run once in the background, started after the last change of profiles, README, test and DECISIONS (last change 19:25:42 UTC, start 19:25:47); the last line of `.tmp/timpp-verify.log` is `exit 0`. The step was interrupted after that run; afterwards the file times were compared (nothing in the tree is newer than its start) and the step's own checks were run again.

Verify: exit 0
Verify time: 1533 s

**`pnpm exec tsx autobuild/steps/timpp-noted.ts profiles jobber google-contacts outlook-contacts` exits 0.** Output: `profiles jobber google-contacts outlook-contacts: every noted column is there`. The same over all seven systems exits 0 too.

**`crm-profiles.test.ts` and `crm-exports-run.test.ts` pass.** The step's first check (four test files with its counted titles) exits 0: `303 tests, every label counted`. It counts `static:`, `owner:`, `readme:`, `named:`, `apart:`, `subset:` for the seven profiles, `recognise:` and `columns:` for the thirteen exports, 2 `complete:`, 3 `none:`, the `broken:` titles, and `1a read:`, `1a recognised:`, `1a rows:`, `1a columns:`, `1a plan:`, `left out:` for the thirteen exports, both zips read. `crm-exports-run.test.ts` is unchanged. The check of the types exits 0.

**At most three rounds of repair.** None was needed: every target was met in the first run.

KIMP1a: (`pnpm exec tsx tools/kpi/crm-exports.ts --print`)

    hubspot: recognised 100 % (10 of 10), wrong 0, rows 100 % (387 of 387), columns 100 % (123 of 123): met
    pipedrive: recognised 100 % (5 of 5), wrong 0, rows 100 % (220 of 220), columns 100 % (47 of 47): met
    salesforce: recognised 100 % (9 of 9), wrong 0, rows 100 % (259 of 259), columns 100 % (131 of 131): met
    zoho-crm: recognised 100 % (7 of 7), wrong 0, rows 100 % (256 of 256), columns 100 % (131 of 131): met
    jobber: recognised 100 % (1 of 1), wrong 0, rows 100 % (47 of 47), columns 100 % (30 of 30): met
    google-contacts: recognised 100 % (2 of 2), wrong 0, rows 100 % (92 of 92), columns 100 % (106 of 106): met
    outlook-contacts: recognised 100 % (5 of 5), wrong 0, rows 100 % (230 of 230), columns 100 % (338 of 338): met

The figures say that the profiles agree with our own invented files, whose headers come from the same notes and memory. They do not show that a real export is recognised.

Each profile alone against every table of the thirteen exports (left-out tables count as own):

| Profile | Own tables recognised | Others' tables recognised | Columns right |
| --- | --- | --- | --- |
| hubspot | 10 of 10 | 0 of 30 | 100 % |
| pipedrive | 5 of 5 | 0 of 35 | 100 % |
| salesforce | 9 of 9 | 0 of 31 | 100 % |
| zoho-crm | 7 of 7 | 0 of 33 | 100 % |
| jobber | 1 of 1 | 0 of 39 | 100 % |
| google-contacts | 2 of 2 | 0 of 38 | 100 % |
| outlook-contacts | 5 of 5 | 0 of 35 | 100 % |

Limits:

- `jobber`: client-rows 2 rows; missing required 3 rows (last_name). Named in the README: client-rows, missing-required, currency.
- `google-contacts`: no row marked; missing required 8 rows (last_name). Named in the README: missing-required.
- `outlook-contacts`: no row marked; missing required 20 rows (last_name). Named in the README: missing-required, row-filter.
- The four systems before: hubspot ids-joined 4, missing required 18; pipedrive 8; salesforce 11; zoho-crm 11.
- What no fixture shows: under American settings the note expects Outlook to divide `Categories` by a comma; the profile divides at `;` alone (the format has one separator), so several categories then become one new tag. A classic Outlook file from which the owner dropped `User 1` is not recognised.

Fixture findings: none that keeps a check from passing. For the reviewer: the new field `notes` is labelled `Description` in all profiles, because Salesforce and Zoho CRM gave it that label and the `labels:` test wants one. The three systems of this step call the column `Notes` or `Note`, so `Notes` would be the better label; that means changing `salesforce.json` and `zoho-crm.json`, which this step may not.

Deviations:

- The noted list has the box number of an Outlook address behind the other parts; the profile joins it between the street and the city. Every noted column still fills its field.

Use of existing code (rule 14): nothing generic was built (profiles are product data), so nothing was searched.

UI deferred (rule 16): none.

Skipped: none. No live check belongs to this step.

The house still has no check of template data in `tools/checks`: `record-tables.mjs` and `log-tables.mjs` scan the folder `templates` for other matters, `no-crm-code.mjs` only bounds where CRM words may stand. The test is the check.

## Plan changes needed:

- TIMPPS09a: none.
- TIMPPS07b: none in the interfaces. The reader's 23 columns are exactly those of the list (no `categories`, no `department`), and the `complete:` titles accept an eighth profile without a change. To know: new fields must reuse the labels of the profiles here (`phone_2` "Phone 2", `phone_3` "Phone 3", `phone_labels` "Phone labels", `email_2` "Secondary email", `email_3` "Third email", `notes` "Description", `address` "Address", `company_name` "Company name"), or `labels:` fails.
- TIMPPS08b: none. `unread` is already empty for all thirteen exports, and the fault of TIMPPS06 in `profile-plan.ts` is repaired (Salesforce columns now 100 %).
- TIMPPS09b: none in the brief. TIMPKS10 and `surface.test.ts` are in the tree; of TIMPR no commit after TIMPRS07 is, so its wait for TIMPRS08 still holds.
- TIMPPS10: none in the brief. `docs/ARCHITECTURE.md` has a section of TIMPK but none of TIMPR yet, so its wait still holds. `git grep '// TIMPP' -- packages` finds nothing today; the brief already says what to write then.

## Column names

No real export file was available. The names come from the notes in `docs/design/part-40-vendors/`; [M] is memory and [Own] our own reading there. No header was added from memory in this step. From memory are only words in cells: `Sant` and `Falskt`, `yes` and `no`, the comma between the tags of Jobber.

| Table | Column | From the notes (section) | From memory |
| --- | --- | --- | --- |
| jobber clients | `J-ID` | `J-ID`: `jobber.md` 2.3 |  |
| jobber clients | `Is Company?` | `Is Company?`, `Is Company`: `jobber.md` 2.3 |  |
| jobber clients | `Display Name` | `Display Name`, `Full name`: `jobber.md` 2.3; the other names are those of its import |  |
| jobber clients | `Company Name` | `Company Name`: `jobber.md` 2.3 |  |
| jobber clients | `Title` | `Title`: `jobber.md` 2.3 |  |
| jobber clients | `First Name` | `First Name`: `jobber.md` 2.3 |  |
| jobber clients | `Last Name` | `Last Name`: `jobber.md` 2.3 |  |
| jobber clients | `E-mails` | `E-mails`, `Email`: `jobber.md` 2.3; the other names are those of its import |  |
| jobber clients | `Main Phone #s` | `Main Phone #s`, `Main Phone`: `jobber.md` 2.3; the other names are those of its import |  |
| jobber clients | `Mobile Phone #s` | `Mobile Phone #s`, `Mobile Phone`: `jobber.md` 2.3; the other names are those of its import |  |
| jobber clients | `Home Phone #s` | `Home Phone #s`, `Home Phone`: `jobber.md` 2.3; the other names are those of its import |  |
| jobber clients | `Work Phone #s` | `Work Phone #s`, `Work Phone`: `jobber.md` 2.3; the other names are those of its import |  |
| jobber clients | `Fax Phone #s` | `Fax Phone #s`, `Fax`: `jobber.md` 2.3; the other names are those of its import |  |
| jobber clients | `Other Phone #s` | `Other Phone #s`, `Other Phone`: `jobber.md` 2.3; the other names are those of its import |  |
| jobber clients | `Text Message Enabled Phone #` | `Text Message Enabled Phone #`, `Text Message Enabled Phone Number`: `jobber.md` 2.3; the other names are those of its import |  |
| jobber clients | `Tags` | `Tags`: `jobber.md` 2.3 |  |
| jobber clients | `Lead Source` | `Lead Source`: `jobber.md` 2.3 |  |
| jobber clients | `Created Date` | `Created Date`: `jobber.md` 2.3 |  |
| jobber clients | `Archived` | `Archived`: `jobber.md` 2.3 |  |
| jobber clients | `Receives automatic visit reminders?` | `Receives automatic visit reminders?`: `jobber.md` 2.3 |  |
| jobber clients | `Receives automatic job follow-ups?` | `Receives automatic job follow-ups?`: `jobber.md` 2.3 |  |
| jobber clients | `Receives automatic quote follow-ups?` | `Receives automatic quote follow-ups?`: `jobber.md` 2.3 |  |
| jobber clients | `Receives automatic invoice follow-ups?` | `Receives automatic invoice follow-ups?`: `jobber.md` 2.3 |  |
| jobber clients | `Service Property Name` | `Service Property Name`: `jobber.md` 2.3 |  |
| jobber clients | `Service Street 1` | `Service Street 1`, `Street`: `jobber.md` 2.3; the other names are those of its import |  |
| jobber clients | `Service Street 2` | `Service Street 2`: `jobber.md` 2.3 |  |
| jobber clients | `Service City` | `Service City`, `City`: `jobber.md` 2.3; the other names are those of its import |  |
| jobber clients | `Service State` | `Service State`, `Service Province`, `Province/State`, `State`, `Province`: `jobber.md` 2.3; `Service Province` our reading of it, marked [Own]; the other names without `Service` are those of its import |  |
| jobber clients | `Service Zip code` | `Service Zip code`, `Service Postal Code`, `Postal Code`, `Zip code`: `jobber.md` 2.3; `Service Postal Code` our reading of it, marked [Own]; the other names without `Service` are those of its import |  |
| jobber clients | `Service Country` | `Service Country`, `Country`: `jobber.md` 2.3; the other names are those of its import |  |
| jobber clients | `Billing Street 1` | `Billing Street 1`: `jobber.md` 2.3 |  |
| jobber clients | `Billing Street 2` | `Billing Street 2`: `jobber.md` 2.3 |  |
| jobber clients | `Billing City` | `Billing City`: `jobber.md` 2.3 |  |
| jobber clients | `Billing State` | `Billing State`, `Billing Province`: `jobber.md` 2.3; `Billing Province` our reading of it, marked [Own] |  |
| jobber clients | `Billing Zip code` | `Billing Zip code`, `Billing Postal Code`: `jobber.md` 2.3; `Billing Postal Code` our reading of it, marked [Own] |  |
| jobber clients | `Billing Country` | `Billing Country`: `jobber.md` 2.3 |  |
| jobber clients | `Account Balance` | `Account Balance`: `jobber.md` 2.3, a header of its import |  |
| jobber clients | `Note` | `Note`: `jobber.md` 2.3, a header of its import |  |
| google-contacts contacts-new | `First Name` | `First Name`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Middle Name` | `Middle Name`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Last Name` | `Last Name`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Phonetic First Name` | `Phonetic First Name`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Phonetic Middle Name` | `Phonetic Middle Name`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Phonetic Last Name` | `Phonetic Last Name`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Name Prefix` | `Name Prefix`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Name Suffix` | `Name Suffix`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Nickname` | `Nickname`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `File As` | `File As`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Organization Name` | `Organization Name`, `Organisation Name`: `google-contacts.md` 2.3; `Organisation Name` as its import template writes it (2.4) |  |
| google-contacts contacts-new | `Organization Title` | `Organization Title`, `Organisation Title`: `google-contacts.md` 2.3; `Organisation Title` as its import template writes it (2.4) |  |
| google-contacts contacts-new | `Organization Department` | `Organization Department`, `Organisation Department`: `google-contacts.md` 2.3; `Organisation Department` as its import template writes it (2.4) |  |
| google-contacts contacts-new | `Birthday` | `Birthday`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Notes` | `Notes`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Photo` | `Photo`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Labels` | `Labels`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `E-mail 1 - Label` | `E-mail 1 - Label`, `Email 1 - Label`: `google-contacts.md` 2.3; `Email 1 - Label` as its import template writes it (2.4) |  |
| google-contacts contacts-new | `E-mail 1 - Value` | `E-mail 1 - Value`, `Email 1 - Value`: `google-contacts.md` 2.3; `Email 1 - Value` as its import template writes it (2.4) |  |
| google-contacts contacts-new | `E-mail 2 - Label` | `E-mail 2 - Label`, `Email 2 - Label`: `google-contacts.md` 2.3; `Email 2 - Label` as its import template writes it (2.4) |  |
| google-contacts contacts-new | `E-mail 2 - Value` | `E-mail 2 - Value`, `Email 2 - Value`: `google-contacts.md` 2.3; `Email 2 - Value` as its import template writes it (2.4) |  |
| google-contacts contacts-new | `E-mail 3 - Label` | `E-mail 3 - Label`, `Email 3 - Label`: `google-contacts.md` 2.3; `Email 3 - Label` as its import template writes it (2.4) |  |
| google-contacts contacts-new | `E-mail 3 - Value` | `E-mail 3 - Value`, `Email 3 - Value`: `google-contacts.md` 2.3; `Email 3 - Value` as its import template writes it (2.4) |  |
| google-contacts contacts-new | `E-mail 4 - Label` | `E-mail 4 - Label`, `Email 4 - Label`: `google-contacts.md` 2.3, by its numbering; `Email 4 - Label` as its import template writes it (2.4) |  |
| google-contacts contacts-new | `E-mail 4 - Value` | `E-mail 4 - Value`, `Email 4 - Value`: `google-contacts.md` 2.3, by its numbering; `Email 4 - Value` as its import template writes it (2.4) |  |
| google-contacts contacts-new | `E-mail 5 - Label` | `E-mail 5 - Label`, `Email 5 - Label`: `google-contacts.md` 2.3, by its numbering; `Email 5 - Label` as its import template writes it (2.4) |  |
| google-contacts contacts-new | `E-mail 5 - Value` | `E-mail 5 - Value`, `Email 5 - Value`: `google-contacts.md` 2.3, by its numbering; `Email 5 - Value` as its import template writes it (2.4) |  |
| google-contacts contacts-new | `Phone 1 - Label` | `Phone 1 - Label`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Phone 1 - Value` | `Phone 1 - Value`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Phone 2 - Label` | `Phone 2 - Label`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Phone 2 - Value` | `Phone 2 - Value`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Phone 3 - Label` | `Phone 3 - Label`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Phone 3 - Value` | `Phone 3 - Value`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Phone 4 - Label` | `Phone 4 - Label`: `google-contacts.md` 2.3, by its numbering |  |
| google-contacts contacts-new | `Phone 4 - Value` | `Phone 4 - Value`: `google-contacts.md` 2.3, by its numbering |  |
| google-contacts contacts-new | `Phone 5 - Label` | `Phone 5 - Label`: `google-contacts.md` 2.3, by its numbering |  |
| google-contacts contacts-new | `Phone 5 - Value` | `Phone 5 - Value`: `google-contacts.md` 2.3, by its numbering |  |
| google-contacts contacts-new | `Address 1 - Label` | `Address 1 - Label`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Address 1 - Formatted` | `Address 1 - Formatted`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Address 1 - Street` | `Address 1 - Street`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Address 1 - Extended Address` | `Address 1 - Extended Address`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Address 1 - PO Box` | `Address 1 - PO Box`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Address 1 - City` | `Address 1 - City`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Address 1 - Region` | `Address 1 - Region`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Address 1 - Postal Code` | `Address 1 - Postal Code`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Address 1 - Country` | `Address 1 - Country`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Address 2 - Label` | `Address 2 - Label`: `google-contacts.md` 2.3, by its numbering |  |
| google-contacts contacts-new | `Address 2 - Formatted` | `Address 2 - Formatted`: `google-contacts.md` 2.3, by its numbering |  |
| google-contacts contacts-new | `Address 2 - Street` | `Address 2 - Street`: `google-contacts.md` 2.3, by its numbering |  |
| google-contacts contacts-new | `Address 2 - Extended Address` | `Address 2 - Extended Address`: `google-contacts.md` 2.3, by its numbering |  |
| google-contacts contacts-new | `Address 2 - PO Box` | `Address 2 - PO Box`: `google-contacts.md` 2.3, by its numbering |  |
| google-contacts contacts-new | `Address 2 - City` | `Address 2 - City`: `google-contacts.md` 2.3, by its numbering |  |
| google-contacts contacts-new | `Address 2 - Region` | `Address 2 - Region`: `google-contacts.md` 2.3, by its numbering |  |
| google-contacts contacts-new | `Address 2 - Postal Code` | `Address 2 - Postal Code`: `google-contacts.md` 2.3, by its numbering |  |
| google-contacts contacts-new | `Address 2 - Country` | `Address 2 - Country`: `google-contacts.md` 2.3, by its numbering |  |
| google-contacts contacts-new | `Relation 1 - Label` | `Relation 1 - Label`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Relation 1 - Value` | `Relation 1 - Value`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Website 1 - Label` | `Website 1 - Label`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Website 1 - Value` | `Website 1 - Value`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Event 1 - Label` | `Event 1 - Label`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Event 1 - Value` | `Event 1 - Value`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Custom Field 1 - Label` | `Custom Field 1 - Label`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Custom Field 1 - Value` | `Custom Field 1 - Value`: `google-contacts.md` 2.3 |  |
| google-contacts contacts-new | `Relation 2 - Label` | `Relation 2 - Label`: `google-contacts.md` 2.3, by its numbering |  |
| google-contacts contacts-new | `Relation 2 - Value` | `Relation 2 - Value`: `google-contacts.md` 2.3, by its numbering |  |
| google-contacts contacts-new | `Website 2 - Label` | `Website 2 - Label`: `google-contacts.md` 2.3, by its numbering |  |
| google-contacts contacts-new | `Website 2 - Value` | `Website 2 - Value`: `google-contacts.md` 2.3, by its numbering |  |
| google-contacts contacts-new | `Event 2 - Label` | `Event 2 - Label`: `google-contacts.md` 2.3, by its numbering |  |
| google-contacts contacts-new | `Event 2 - Value` | `Event 2 - Value`: `google-contacts.md` 2.3, by its numbering |  |
| google-contacts contacts-new | `Custom Field 2 - Label` | `Custom Field 2 - Label`: `google-contacts.md` 2.3, by its numbering |  |
| google-contacts contacts-new | `Custom Field 2 - Value` | `Custom Field 2 - Value`: `google-contacts.md` 2.3, by its numbering |  |
| google-contacts contacts-old | `Name` | `Name`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Given Name` | `Given Name`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Additional Name` | `Additional Name`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Family Name` | `Family Name`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Yomi Name` | `Yomi Name`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Given Name Yomi` | `Given Name Yomi`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Additional Name Yomi` | `Additional Name Yomi`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Family Name Yomi` | `Family Name Yomi`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Name Prefix` | `Name Prefix`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Name Suffix` | `Name Suffix`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Initials` | `Initials`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Nickname` | `Nickname`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Short Name` | `Short Name`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Maiden Name` | `Maiden Name`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Birthday` | `Birthday`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Gender` | `Gender`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Hobby` | `Hobby`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Location` | `Location`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Billing Information` | `Billing Information`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Directory Server` | `Directory Server`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Mileage` | `Mileage`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Occupation` | `Occupation`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Sensitivity` | `Sensitivity`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Priority` | `Priority`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Subject` | `Subject`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Notes` | `Notes`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Language` | `Language`: `google-contacts.md` 2.4, marked [M] |  |
| google-contacts contacts-old | `Photo` | `Photo`: `google-contacts.md` 2.4, marked [M] |  |
| google-contacts contacts-old | `Group Membership` | `Group Membership`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `IM 1 - Type` | `IM 1 - Type`: `google-contacts.md` 2.4, marked [M] |  |
| google-contacts contacts-old | `IM 1 - Service` | `IM 1 - Service`: `google-contacts.md` 2.4, marked [M] |  |
| google-contacts contacts-old | `IM 1 - Value` | `IM 1 - Value`: `google-contacts.md` 2.4, marked [M] |  |
| google-contacts contacts-old | `Organization 1 - Type` | `Organization 1 - Type`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Organization 1 - Name` | `Organization 1 - Name`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Organization 1 - Yomi Name` | `Organization 1 - Yomi Name`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Organization 1 - Title` | `Organization 1 - Title`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Organization 1 - Department` | `Organization 1 - Department`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Organization 1 - Symbol` | `Organization 1 - Symbol`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Organization 1 - Location` | `Organization 1 - Location`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Organization 1 - Job Description` | `Organization 1 - Job Description`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `E-mail 1 - Type` | `E-mail 1 - Type`, `Email 1 - Type`: `google-contacts.md` 2.4; `Email 1 - Type` after the spelling of its import template (2.4) |  |
| google-contacts contacts-old | `E-mail 1 - Value` | `E-mail 1 - Value`, `Email 1 - Value`: `google-contacts.md` 2.4; `Email 1 - Value` as its import template writes it (2.4) |  |
| google-contacts contacts-old | `E-mail 2 - Type` | `E-mail 2 - Type`, `Email 2 - Type`: `google-contacts.md` 2.4; `Email 2 - Type` after the spelling of its import template (2.4) |  |
| google-contacts contacts-old | `E-mail 2 - Value` | `E-mail 2 - Value`, `Email 2 - Value`: `google-contacts.md` 2.4; `Email 2 - Value` as its import template writes it (2.4) |  |
| google-contacts contacts-old | `E-mail 3 - Type` | `E-mail 3 - Type`, `Email 3 - Type`: `google-contacts.md` 2.4; `Email 3 - Type` after the spelling of its import template (2.4) |  |
| google-contacts contacts-old | `E-mail 3 - Value` | `E-mail 3 - Value`, `Email 3 - Value`: `google-contacts.md` 2.4; `Email 3 - Value` as its import template writes it (2.4) |  |
| google-contacts contacts-old | `E-mail 4 - Type` | `E-mail 4 - Type`, `Email 4 - Type`: `google-contacts.md` 2.4, by its numbering; `Email 4 - Type` after the spelling of its import template (2.4) |  |
| google-contacts contacts-old | `E-mail 4 - Value` | `E-mail 4 - Value`, `Email 4 - Value`: `google-contacts.md` 2.4, by its numbering; `Email 4 - Value` as its import template writes it (2.4) |  |
| google-contacts contacts-old | `E-mail 5 - Type` | `E-mail 5 - Type`, `Email 5 - Type`: `google-contacts.md` 2.4, by its numbering; `Email 5 - Type` after the spelling of its import template (2.4) |  |
| google-contacts contacts-old | `E-mail 5 - Value` | `E-mail 5 - Value`, `Email 5 - Value`: `google-contacts.md` 2.4, by its numbering; `Email 5 - Value` as its import template writes it (2.4) |  |
| google-contacts contacts-old | `Phone 1 - Type` | `Phone 1 - Type`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Phone 1 - Value` | `Phone 1 - Value`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Phone 2 - Type` | `Phone 2 - Type`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Phone 2 - Value` | `Phone 2 - Value`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Phone 3 - Type` | `Phone 3 - Type`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Phone 3 - Value` | `Phone 3 - Value`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Phone 4 - Type` | `Phone 4 - Type`: `google-contacts.md` 2.4, by its numbering |  |
| google-contacts contacts-old | `Phone 4 - Value` | `Phone 4 - Value`: `google-contacts.md` 2.4, by its numbering |  |
| google-contacts contacts-old | `Phone 5 - Type` | `Phone 5 - Type`: `google-contacts.md` 2.4, by its numbering |  |
| google-contacts contacts-old | `Phone 5 - Value` | `Phone 5 - Value`: `google-contacts.md` 2.4, by its numbering |  |
| google-contacts contacts-old | `Address 1 - Type` | `Address 1 - Type`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Address 1 - Formatted` | `Address 1 - Formatted`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Address 1 - Street` | `Address 1 - Street`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Address 1 - Extended Address` | `Address 1 - Extended Address`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Address 1 - PO Box` | `Address 1 - PO Box`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Address 1 - City` | `Address 1 - City`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Address 1 - Region` | `Address 1 - Region`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Address 1 - Postal Code` | `Address 1 - Postal Code`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Address 1 - Country` | `Address 1 - Country`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Address 2 - Type` | `Address 2 - Type`: `google-contacts.md` 2.4, by its numbering |  |
| google-contacts contacts-old | `Address 2 - Formatted` | `Address 2 - Formatted`: `google-contacts.md` 2.4, by its numbering |  |
| google-contacts contacts-old | `Address 2 - Street` | `Address 2 - Street`: `google-contacts.md` 2.4, by its numbering |  |
| google-contacts contacts-old | `Address 2 - Extended Address` | `Address 2 - Extended Address`: `google-contacts.md` 2.4, by its numbering |  |
| google-contacts contacts-old | `Address 2 - PO Box` | `Address 2 - PO Box`: `google-contacts.md` 2.4, by its numbering |  |
| google-contacts contacts-old | `Address 2 - City` | `Address 2 - City`: `google-contacts.md` 2.4, by its numbering |  |
| google-contacts contacts-old | `Address 2 - Region` | `Address 2 - Region`: `google-contacts.md` 2.4, by its numbering |  |
| google-contacts contacts-old | `Address 2 - Postal Code` | `Address 2 - Postal Code`: `google-contacts.md` 2.4, by its numbering |  |
| google-contacts contacts-old | `Address 2 - Country` | `Address 2 - Country`: `google-contacts.md` 2.4, by its numbering |  |
| google-contacts contacts-old | `Relation 1 - Type` | `Relation 1 - Type`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Relation 1 - Value` | `Relation 1 - Value`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Website 1 - Type` | `Website 1 - Type`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Website 1 - Value` | `Website 1 - Value`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Event 1 - Type` | `Event 1 - Type`: `google-contacts.md` 2.4, marked [M] |  |
| google-contacts contacts-old | `Event 1 - Value` | `Event 1 - Value`: `google-contacts.md` 2.4, marked [M] |  |
| google-contacts contacts-old | `Custom Field 1 - Type` | `Custom Field 1 - Type`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Custom Field 1 - Value` | `Custom Field 1 - Value`: `google-contacts.md` 2.4 |  |
| google-contacts contacts-old | `Relation 2 - Type` | `Relation 2 - Type`: `google-contacts.md` 2.4, by its numbering |  |
| google-contacts contacts-old | `Relation 2 - Value` | `Relation 2 - Value`: `google-contacts.md` 2.4, by its numbering |  |
| google-contacts contacts-old | `Website 2 - Type` | `Website 2 - Type`: `google-contacts.md` 2.4, by its numbering |  |
| google-contacts contacts-old | `Website 2 - Value` | `Website 2 - Value`: `google-contacts.md` 2.4, by its numbering |  |
| google-contacts contacts-old | `Event 2 - Type` | `Event 2 - Type`: `google-contacts.md` 2.4, by its numbering, marked [M] |  |
| google-contacts contacts-old | `Event 2 - Value` | `Event 2 - Value`: `google-contacts.md` 2.4, by its numbering, marked [M] |  |
| google-contacts contacts-old | `Custom Field 2 - Type` | `Custom Field 2 - Type`: `google-contacts.md` 2.4, by its numbering |  |
| google-contacts contacts-old | `Custom Field 2 - Value` | `Custom Field 2 - Value`: `google-contacts.md` 2.4, by its numbering |  |
| outlook-contacts contacts-classic | `Title` | `Title`, `Titel`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `First Name` | `First Name`, `Förnamn`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Middle Name` | `Middle Name`, `Mellannamn`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Last Name` | `Last Name`, `Efternamn`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Suffix` | `Suffix`, `Namnsuffix`: `outlook-contacts.md` 2.2; `Suffix` in Swedish marked [M] |  |
| outlook-contacts contacts-classic | `Company` | `Company`, `Företag`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Department` | `Department`, `Avdelning`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Job Title` | `Job Title`, `Befattning`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Business Street` | `Business Street`, `Gatuadress, arbete`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Business Street 2` | `Business Street 2`, `Gatuadress 2, arbete`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Business Street 3` | `Business Street 3`, `Gatuadress 3, arbete`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Business City` | `Business City`, `Ort, arbete`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Business State` | `Business State`, `Region, arbete`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Business Postal Code` | `Business Postal Code`, `Postadress, arbete`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Business Country/Region` | `Business Country/Region`, `Business Country`, `Land, arbete`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Home Street` | `Home Street`, `Gatuadress, hem`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Home Street 2` | `Home Street 2`, `Gatuadress 2, hem`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Home Street 3` | `Home Street 3`, `Gatuadress 3, hem`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Home City` | `Home City`, `Hemort`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Home State` | `Home State`, `Region, hem`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Home Postal Code` | `Home Postal Code`, `Postnr, hem`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Home Country/Region` | `Home Country/Region`, `Home Country`, `Land, hem`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Other Street` | `Other Street`, `Annan gata`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Other Street 2` | `Other Street 2`, `Annan gata 2`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Other Street 3` | `Other Street 3`, `Annan gata 3`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Other City` | `Other City`, `Annan ort`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Other State` | `Other State`, `Annan region`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Other Postal Code` | `Other Postal Code`, `Annat postnummer`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Other Country/Region` | `Other Country/Region`, `Other Country`, `Annat land`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Assistant's Phone` | `Assistant's Phone`, `Telefon, assistent`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Business Fax` | `Business Fax`, `Fax arbete`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Business Phone` | `Business Phone`, `Arbete`, `Telefon (arbete)`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Business Phone 2` | `Business Phone 2`, `Telefon 2, arbete`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Callback` | `Callback`, `Motringning`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Car Phone` | `Car Phone`, `Biltelefon`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Company Main Phone` | `Company Main Phone`, `Företag, växel`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Home Fax` | `Home Fax`, `Fax, hem`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Home Phone` | `Home Phone`, `Hem`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Home Phone 2` | `Home Phone 2`, `Telefon 2, hem`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `ISDN` | `ISDN`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Mobile Phone` | `Mobile Phone`, `Mobiltelefon`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Other Fax` | `Other Fax`, `Fax, annan`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Other Phone` | `Other Phone`, `Telefon, annan`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Pager` | `Pager`, `Personsökare`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Primary Phone` | `Primary Phone`, `Telefon 1`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Radio Phone` | `Radio Phone`, `Telefon 2`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `TTY/TDD Phone` | `TTY/TDD Phone`, `TTY/TDD-telefon`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Telex` | `Telex`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Account` | `Account`, `Konto`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Anniversary` | `Anniversary`, `Årsdag`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Assistant's Name` | `Assistant's Name`, `Namn, assistent`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Billing Information` | `Billing Information`, `Fakturering`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Birthday` | `Birthday`, `Födelsedag`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Business Address PO Box` | `Business Address PO Box`, `Arbetsadress, box`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Categories` | `Categories`, `Kategorier`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Children` | `Children`, `Barn`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Directory Server` | `Directory Server`, `Katalogserver`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `E-mail Address` | `E-mail Address`, `E-postadress`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `E-mail Type` | `E-mail Type`, `E-posttyp`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `E-mail Display Name` | `E-mail Display Name`, `E-postnamn`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `E-mail 2 Address` | `E-mail 2 Address`, `E-postadress 2`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `E-mail 2 Type` | `E-mail 2 Type`, `E-posttyp 2`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `E-mail 2 Display Name` | `E-mail 2 Display Name`, `E-postnamn 2`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `E-mail 3 Address` | `E-mail 3 Address`, `E-postadress 3`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `E-mail 3 Type` | `E-mail 3 Type`, `E-posttyp 3`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `E-mail 3 Display Name` | `E-mail 3 Display Name`, `E-postnamn 3`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Gender` | `Gender`, `Kön`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Government ID Number` | `Government ID Number`, `Personnummer`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Hobby` | `Hobby`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Home Address PO Box` | `Home Address PO Box`, `Hemadress, box`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Initials` | `Initials`, `Initialer`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Internet Free Busy` | `Internet Free Busy`, `Ledig/upptagen-information för Internet`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Keywords` | `Keywords`, `Nyckelord`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Language` | `Language`, `Språk`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Location` | `Location`, `Plats`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Manager's Name` | `Manager's Name`, `Namn, chef`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Mileage` | `Mileage`, `Reseersättning (km)`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Notes` | `Notes`, `Anteckningar`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Office Location` | `Office Location`, `Arbetsplats`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Organizational ID Number` | `Organizational ID Number`, `Organisationsnummer`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Other Address PO Box` | `Other Address PO Box`, `Annan adress, box`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Priority` | `Priority`, `Prioritet`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Private` | `Private`, `Privat`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Profession` | `Profession`, `Yrke`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Referred By` | `Referred By`, `Referens`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Sensitivity` | `Sensitivity`, `Känslighet`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Spouse` | `Spouse`, `Make maka`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `User 1` | `User 1`, `Användare 1`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `User 2` | `User 2`, `Användare 2`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `User 3` | `User 3`, `Användare 3`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `User 4` | `User 4`, `Användare 4`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Web Page` | `Web Page`, `Webbsida`: `outlook-contacts.md` 2.2 |  |
| outlook-contacts contacts-classic | `Business Address` | `Business Address`: `google-contacts.md` 2.5, marked [M] |  |
| outlook-contacts contacts-classic | `Home Address` | `Home Address`: `google-contacts.md` 2.5, marked [M] |  |
| outlook-contacts contacts-classic | `Other Address` | `Other Address`: `google-contacts.md` 2.5, marked [M] |  |
| outlook-contacts contacts-web | `First Name` | `First Name`, `Förnamn`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Middle Name` | `Middle Name`, `Mellannamn`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Last Name` | `Last Name`, `Efternamn`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Title` | `Title`, `Titel`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Suffix` | `Suffix`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Nickname` | `Nickname`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Given Yomi` | `Given Yomi`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Surname Yomi` | `Surname Yomi`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `E-mail Address` | `E-mail Address`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `E-mail 2 Address` | `E-mail 2 Address`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `E-mail 3 Address` | `E-mail 3 Address`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Home Phone` | `Home Phone`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Home Phone 2` | `Home Phone 2`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Business Phone` | `Business Phone`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Business Phone 2` | `Business Phone 2`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Mobile Phone` | `Mobile Phone`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Car Phone` | `Car Phone`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Other Phone` | `Other Phone`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Primary Phone` | `Primary Phone`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Pager` | `Pager`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Business Fax` | `Business Fax`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Home Fax` | `Home Fax`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Other Fax` | `Other Fax`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Company Main Phone` | `Company Main Phone`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Callback` | `Callback`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Radio Phone` | `Radio Phone`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Telex` | `Telex`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `TTY/TDD Phone` | `TTY/TDD Phone`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `IMAddress` | `IMAddress`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Job Title` | `Job Title`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Department` | `Department`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Company` | `Company`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Office Location` | `Office Location`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Manager's Name` | `Manager's Name`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Assistant's Name` | `Assistant's Name`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Assistant's Phone` | `Assistant's Phone`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Company Yomi` | `Company Yomi`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Business Street` | `Business Street`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Business City` | `Business City`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Business State` | `Business State`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Business Postal Code` | `Business Postal Code`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Business Country/Region` | `Business Country/Region`, `Business Country`: `outlook-contacts.md` 2.3; `Business Country` 2.2 |  |
| outlook-contacts contacts-web | `Home Street` | `Home Street`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Home City` | `Home City`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Home State` | `Home State`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Home Postal Code` | `Home Postal Code`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Home Country/Region` | `Home Country/Region`, `Home Country`: `outlook-contacts.md` 2.3; `Home Country` 2.2 |  |
| outlook-contacts contacts-web | `Other Street` | `Other Street`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Other City` | `Other City`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Other State` | `Other State`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Other Postal Code` | `Other Postal Code`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Other Country/Region` | `Other Country/Region`, `Other Country`: `outlook-contacts.md` 2.3; `Other Country` 2.2 |  |
| outlook-contacts contacts-web | `Personal Web Page` | `Personal Web Page`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Spouse` | `Spouse`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Schools` | `Schools`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Hobby` | `Hobby`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Location` | `Location`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Web Page` | `Web Page`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Birthday` | `Birthday`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Anniversary` | `Anniversary`: `outlook-contacts.md` 2.3 |  |
| outlook-contacts contacts-web | `Notes` | `Notes`: `outlook-contacts.md` 2.3 |  |
