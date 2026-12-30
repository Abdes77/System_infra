# Review of TIMPVWS05 · Profiles before the rules: the wiring, and what each platform must fill

The wiring and the work limit are right as far as I could find: no product code was changed. The four lists were changed as the track session decided, and `compare` with them.

Files changed, all in `packages/server/test/intake/connected/` unless named: `expected/{pipedrive,jobber,google_contacts,microsoft_contacts}.json`, `expected.ts`, `expected.test.ts`, `wired.test.ts`; `templates/crm/intake/README.md`; `docs/DECISIONS.md`. No path the builder was barred from and no frozen contract file was changed, by the step or by this review. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Problems found

| Problem | Seriousness | What I did |
| --- | --- | --- |
| The lists called 70 columns "none", and the company of a contact a link no plan can make, where the profiles for files make a new field. An account would have brought less than a file | high | The lists name the new fields; `compare` counts them as the place |
| `employee_count` of Pipedrive had its place in `company.size`, a choice of ranges; the profile for the file fills a number, `employees` | medium | `company.employees` |
| `compare` passed a plan that finds the owner of the record by e-mail in a column of ids, beside a right field for the person | medium | It is `wrong` now, with a test |
| `compare` could not tell a new field of a record type of the workspace from one of a type the plan makes with the same key | low | They are written differently, with a test |
| `wired:` held the connected profiles against the files by their ids only: two under each other's source would have passed | low | It asks for the key of the source, which is the name of the file. `connected` is empty until S05c |
| `templates/crm/intake/README.md` said that only a seed tool reads the folder | low | One sentence and one line about `connected.ts` |

In `expected.test.ts` two expected texts of the builder changed with the way `compare` writes a place: `new deal.name` is `deal.name (new text)`, `ownerId` is `ownerId (person by id)`. Both cases still have to be `wrong`.

## The note for the reviewer, held against the code

Right: the new fields and their keys (`tools/seed/crm-new-fields.ts`), `company_name` for Google, Microsoft and Jobber, and that Pipedrive's profile for files has no word on `lead_id`. Four things the note does not say:

- **`memberships` of Google stays `contact.tags`.** The file fills a text `labels`, because the group of everybody would become a tag on every contact. The source leaves that group out, so the reason is gone.
- **The service addresses of Jobber stay "none", though the file brings them** (`address`, `property_name`). In the file they stand on the row of the client; through the connection they are rows of their own, and a plan makes one record of a row. **Here an account does bring less than a file**, and no list or profile can change that.
- **Whole lists.** The file has one column for each further address or number, the source one column with all of them as JSON text. Their place is the text field the profiles for files use for the rest: `more_emails`, `more_phones`, `other_address`, `custom_fields`, `chat`. In `email_2` the transform for e-mail would take the JSON for an address.
- **`source` of a Jobber request and `source_name` of a Pipedrive lead** go to `deal.lead_source`, a new field the profiles have for deals; the profiles for these two vendors' files make no record of such a table.

## The three numbers, counted anew

| Platform | Standard fields | With a place | None | A plan can fill | Share |
| --- | --- | --- | --- | --- | --- |
| Pipedrive | 107 | 54 (was 40) | 53 | 52 | 96.3 % |
| Jobber | 142 | 35 (was 22) | 107 | 35 | 100 % |
| Google contacts | 41 | 20 (was 8) | 21 | 19 | 95.0 %, nothing to spare |
| Microsoft contacts | 60 | 39 (was 8) | 21 | 39 | 100 % |

How I know what a plan can fill: a throwaway test (not kept) read each fake whole, made a simple profile out of each list, planned with `matchProfile` and `planFromProfile`, ran `compare` and applied the plan to every row. Nothing was `wrong` for any of the four. `compare` itself counted 20 of 20 for Google, since it does not look at values; the 19 is after `urls` below.

New places by object:

- **Pipedrive** organizations: annual_revenue, employee_count, label_ids. persons: emails_all, phones_all. deals: pipeline_id, won_time, lost_time, lost_reason, label_ids. leads: source_name, label_ids. activities: type, org_id, note.
- **Jobber** clients: isCompany, companyName, title, emails_all, phones_all, the six of billingAddress, isArchived, balance. requests: source.
- **Google** contacts: honorificPrefix, honorificSuffix, nickname, emailAddresses, phoneNumbers, organization, department, address, addresses, note, url, urls, userDefined.
- **Microsoft** contacts: nickName, title, generation, yomiGivenName, yomiSurname, emailAddresses, businessPhones, homePhones, the fifteen of the three addresses, companyName, department, officeLocation, profession, businessHomePage, manager, assistantName, imAddresses, personalNotes.

What is "none" now has the reason the step's report gives, but for these, whose reason was no longer true: the parts of Google's address (`address` holds the whole), Google `organizations` (the main one again; the profile for the file has one too), Microsoft `yomiCompanyName` (a duplicate, as in the file) and `mobilePhone` (`phone` holds it whenever there is one), and Jobber's `properties` (above). The numbers and the paragraph on 95 % in the step's report are replaced by this review.

## For S05c

**How a list names a new field:** `"new"` with its type: `{ "field": "contact.company_name", "new": "text" }`, with `as` where it is an amount or a link: `{ "field": "company.annual_revenue", "new": "money", "as": "money" }`. `compare` counts a `newField` of that key and type, or the `fieldKey` when the workspace has it from an earlier import. Another type, another key, or a new field in place of one the template has is `wrong`. Key and label are those of the profiles for files.

**With a place, but not to be filled by a plan** (leave them open, and name them in the report):

- Pipedrive `activities.lead_id` and `notes.lead_id`: they lead to a deal as `deal_id` does, but to rows of another table, and one field of a plan reads one table. `deal_id` fills the field; the link to a lead stays open.
- Google `contacts.urls`: `website_2` is an address and the column a JSON list, so every value is refused (`invalid_url`). A field that reads it would count as mapped in `compare` and fill nothing: do not write one to get the number.

**Mapped, and still not what a customer expects** (for the track session; the lists cannot show it):

- **Stages and pipelines of Pipedrive come as ids.** `stage_id` and `pipeline_id` hold `21` and `1`, so an open deal gets a new option `21`. The names are only in the list of pipelines, which S05a saves. Somebody has to put them in the place of the ids before a preview is shown.
- The whole lists are JSON text, the main address or number among them, on every contact that has one. Separate columns from the source, as the files have them, would be better.
- `businessPhones` and `homePhones` with two numbers are refused as `invalid_phone` and named in the row; one number is read.
- The text of notes and activities of Pipedrive is HTML and stays so: no transform makes text of it.
- `due_time` of an activity is "none": no profile has a field for it. In a file it would go to the rules, which can make one.
- The fake's fields of activities have no owner and no priority, so the list has none. The source gives `owner_id` when the vendor names it: the profile should know it (`task.assignee` and the owner of the record, by id), and `priority`.

## What I checked besides

- **The work limit.** I went through `planFromProfile` for work the job does not count: the tables no profile knows (ranked anew), the known ones with the names the profile adds, tables of one name, tables left out, more than 50 tables. By reading, I found no upload that does more than was counted.
- **Refusals taken out once, each with a test failing, then put back:** the schema check of a profile (`broken:`), the pins (`not in the workspace:` and the one for connected projects), each half of the counted work (`too wide:`), in `compare` the type of a new field, the type a plan makes and the owner by e-mail, a wrong type and a wrong key in a list (`lists:`), a connected profile without its file (`wired:`). Some ran while an earlier one was still out; each was seen by a test of its own.
- Without profiles the job takes the same path as before the step. `registerServerJobs` has no other caller in a product process than the two entries (the client's through its cron route).
- The builder's red run (six tests, a limit of 5 s suspected) did not come again.

## Commands

- `node autobuild/steps/timpvw-gate.mjs tests <the files of the step's report, with tools/seed/crm-{exports-run,exports-score,exports,profiles,seed}.test.ts> 1 "compare: right" "compare: missing" "compare: wrong place" 'compare: mapped though "none"' "lists:>=8" "wired:>=3" "files:" "broken:" "not in the workspace:" "too wide:>=2"` → `534 tests passed`, `timpvw-gate tests ok`
- `node autobuild/steps/timpvw-gate.mjs static` → typecheck, lint and check `exit 0`, `timpvw-gate static ok`
- No whole `pnpm verify`: the brief leaves it to the track session.
