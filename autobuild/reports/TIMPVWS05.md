STATUS: DONE

# TIMPVWS05 · Profiles before the rules: the wiring, and what each platform must fill

New: `packages/server/src/intake/template-profiles.ts` (exported), `templates/crm/intake/connected.ts`, and in `packages/server/test/intake/connected/` the four lists `expected/*.json`, `expected.ts`, `expected.test.ts`, `wired.test.ts`. Changed: `intake/propose.ts` (`proposeLast`), `jobs/intake-propose.ts`, one import and one call in `apps/client/server/index.ts` and `apps/worker/src/main.ts`, `propose-job.test.ts`.

**For the track session, before S05c: two of the four platforms cannot reach KIMP1's 95 % with the lists as they are right.** Google and Microsoft have 8 fields with a place each, and one of them, the name of the company, cannot be filled: a plan fills a reference only from a row of another table, and the company exists only as a text. That is at most 7 of 8 (87.5 %). Jobber has the same column and can reach 21 of 22 (95.5 %). Pipedrive can reach exactly 38 of 40 (95.0 %), with nothing to spare: `activities.lead_id` and `notes.lead_id` lead to the same field as `deal_id`, and one field of a plan reads one table. Either the plan learns to make or find a company by its name, or the bound for these two platforms is decided anew. I did not call the company "none": "hard to map" is no reason.

## Done when

1. **`expected.test.ts`: `compare:` and `lists:`**, **2. `wired.test.ts`: `wired:`**, **3. the tests of the proposal: `files:`, `broken:`, `not in the workspace:`, `too wide:`**, and **4. the seed tests, unchanged**, in one command on the final code, run twice:
   `node autobuild/steps/timpvw-gate.mjs tests <the files below> 1 "compare: right" "compare: missing" "compare: wrong place" 'compare: mapped though "none"' "lists:>=8" "wired:>=3" "files:" "broken:" "not in the workspace:" "too wide:>=2"` → `528 tests passed`, `timpvw-gate tests ok`, both times.
   Files: `intake/connected/{expected,wired}.test.ts`, `intake/{propose-job,propose,whole-path,no-values,plan}.test.ts`, `isolation/workspace.test.ts`, `request-path/one-reporter.test.ts` (all in `packages/server/test`), `packages/jobs/test/worker-limit.test.ts`, `tools/seed/crm-{exports-run,exports-score,exports,profiles,seed}.test.ts`.
   - `lists:` asks each source, through its fake, for the fields of every object and compares the standard ones with the list both ways; each field named exists in the CRM template and may be written, and an amount, a person or a link says how it is read.
   - `wired:` loads each entry with fresh modules: before it `profilesFor` knows nothing, after it every profile of `connected.ts`, for a workspace with the template.
   - `files:` the English Pipedrive export through the job, in one call and in slices: `matchProfile` is asked once, over all tables, in the last slice; hidden and read-only fields are no targets; what no profile knows has the plan of the rules to the letter.
   - `too wide:` twice. Through the job, with the test's own small bound: the work of the rules inside `planFromProfile` is counted from what they were really given and is never above the least room in which the profile is taken; with less room the job goes by the rules with the types found. At the real `CALL_WORK_MAX`, with made-up record types of 10,000 fields: with one table too many the rules plan it, with one less the profile does, and the counted work stays within the bound.
5. **static**: `node autobuild/steps/timpvw-gate.mjs static` → typecheck, lint and check each `exit 0`, `timpvw-gate static ok` (`deploy-build` is one of the checks).
6. **Numbers and reasons**: below.

Beyond that: `tests --slow packages/server/test/intake/propose.slow.test.ts` → `5 tests passed`. No whole `pnpm verify`, as the brief asks.

I broke the code three ways and restored it: the work of a profile counted as nothing (both `too wide:` fail), the added names not counted (one `too wide:` fails), the call taken out of both entries (both `wired:` fail).

**One red run, cause not proven.** An earlier run of the same files, beside `static`, failed six tests that are not new: four consecutive ones in `propose-job.test.ts` and two in `propose.test.ts`. `tests` prints no messages. The database log shows two statements of the job queue's role taking 2.3 and 3.5 s in that run, so a limit of 5 s passed is likely. The same files were then green in five runs of five: one alone, two beside `static`, and the two of the final command; the intake files also three times of three beside eight busy processes.

## Standard fields and places

| Platform | Standard fields | With a place | None |
|---|---|---|---|
| Pipedrive | 107 | 40 | 67 |
| Jobber | 142 | 22 | 120 |
| Google contacts | 41 | 8 | 33 |
| Microsoft contacts | 60 | 8 | 52 |

### Pipedrive

- **organizations**: 19 fields, 5 with a place (name → company.name, owner_id → company.owner, address → company.address, website → company.website, employee_count → company.size). Without:
  - `id`: The id in the old system: the import keeps it beside the record to know the row again, no field shows it.
  - `address_country`, `address_admin_area_level_1`, `address_admin_area_level_2`, `address_locality`, `address_sublocality`, `address_route`, `address_street_number`, `address_subpremise`, `address_postal_code`: A part of the address: `address` holds the whole of it in one text, as the workspace does.
  - `annual_revenue`: A company has no field for its turnover.
  - `label_ids`: A company has no tags; only a contact has.
  - `add_time`, `update_time`: When the old system made or changed the row: its bookkeeping, not the workspace's.
- **persons**: 13 fields, 7 with a place (first_name → contact.first_name, last_name → contact.last_name, org_id → contact.company, owner_id → contact.owner, emails → contact.email, phones → contact.phone, label_ids → contact.tags). Without:
  - `id`: The id in the old system: the import keeps it beside the record to know the row again, no field shows it.
  - `name`: The same name again: `first_name` and `last_name` hold it in its two parts, as the workspace does.
  - `emails_all`: A contact has one e-mail address, and `emails` holds the main one; there is no place for the others.
  - `phones_all`: A contact has one telephone number, and `phones` holds the main one; there is no place for the others.
  - `add_time`, `update_time`: When the old system made or changed the row: its bookkeeping, not the workspace's.
- **deals**: 19 fields, 9 with a place (title → deal.name, value → deal.amount, value_currency → deal.amount, status → deal.stage, stage_id → deal.stage, person_id → deal.contact, org_id → deal.company, owner_id → deal.owner, expected_close_date → deal.expected_close). Without:
  - `id`: The id in the old system: the import keeps it beside the record to know the row again, no field shows it.
  - `currency`: The same currency again: `value_currency` stands beside the amount and holds it.
  - `pipeline_id`: The workspace has one row of stages for all deals and no field that says which pipeline a deal is in.
  - `won_time`, `lost_time`: A deal has no field for the time it was won or lost; that it was, its stage says.
  - `lost_reason`: A deal has no field for the reason it was lost.
  - `label_ids`: A deal has no tags; only a contact has.
  - `add_time`, `update_time`: When the old system made or changed the row: its bookkeeping, not the workspace's.
  - `is_archived`: A deal has no mark for the archive; its stage says how it ended.
- **leads**: 13 fields, 7 with a place (title → deal.name, value → deal.amount, value_currency → deal.amount, person_id → deal.contact, organization_id → deal.company, owner_id → deal.owner, expected_close_date → deal.expected_close). Without:
  - `id`: The id in the old system: the import keeps it beside the record to know the row again, no field shows it.
  - `source_name`: A deal has no field for where it came from.
  - `add_time`, `update_time`: When the old system made or changed the row: its bookkeeping, not the workspace's.
  - `label_ids`: A deal has no tags; only a contact has.
  - `is_archived`: A deal has no mark for the archive.
- **activities**: 13 fields, 6 with a place (subject → task.title, due_date → task.due, done → task.done, deal_id → task.deal, person_id → task.contact, lead_id → task.deal). Without:
  - `id`: The id in the old system: the import keeps it beside the record to know the row again, no field shows it.
  - `type`: A task has no field for its kind.
  - `due_time`: A task is due on a day and has no field for the time of day.
  - `org_id`: A task has no link to a company, only to a deal and a contact.
  - `note`: A task has no field for a text besides its title.
  - `add_time`, `update_time`: When the old system made or changed the row: its bookkeeping, not the workspace's.
- **notes**: 9 fields, 6 with a place (content → note.body, user_id → note.author, person_id → note.contact, org_id → note.company, deal_id → note.deal, lead_id → note.deal). Without:
  - `id`: The id in the old system: the import keeps it beside the record to know the row again, no field shows it.
  - `add_time`, `update_time`: When the old system made or changed the row: its bookkeeping, not the workspace's.
- **products**: 9 fields, 0 with a place (none). Without:
  - `id`: The id in the old system: the import keeps it beside the record to know the row again, no field shows it.
  - `name`, `code`, `description`, `unit`, `tax`, `prices`: The workspace has no record type for products and prices.
  - `add_time`, `update_time`: When the old system made or changed the row: its bookkeeping, not the workspace's.
- **deal_products**: 12 fields, 0 with a place (none). Without:
  - `id`: The id in the old system: the import keeps it beside the record to know the row again, no field shows it.
  - `deal_id`, `product_id`, `name`, `quantity`, `item_price`, `item_price_currency`, `discount`, `sum`, `sum_currency`: The workspace keeps lines only in a quote, with a number and a date; these belong to a deal, which has none.
  - `add_time`, `update_time`: When the old system made or changed the row: its bookkeeping, not the workspace's.

### Jobber

- **clients**: 25 fields, 6 with a place (companyName → contact.company, firstName → contact.first_name, lastName → contact.last_name, emails → contact.email, phones → contact.phone, tags → contact.tags). Without:
  - `id`: The id in the old system: the import keeps it beside the record to know the row again, no field shows it.
  - `isCompany`: A contact has no field that says it stands for a company.
  - `title`: The form of address (Mr, Dr), not the work a person does: a contact has no field for it.
  - `name`, `secondaryName`: The same names again, put together for show: the first, the last and the company's name hold them.
  - `emails_all`: A contact has one e-mail address, and `emails` holds the main one; there is no place for the others.
  - `phones_all`: A contact has one telephone number, and `phones` holds the main one; there is no place for the others.
  - `billingAddress_street1`, `billingAddress_street2`, `billingAddress_city`, `billingAddress_province`, `billingAddress_postalCode`, `billingAddress_country`: A contact has no address.
  - `isLead`: A contact has no mark for a client who has not bought yet.
  - `isArchived`: A contact has no mark for the archive.
  - `balance`: What a client owes belongs to the invoices, which the workspace does not hold; a contact has no field for an amount.
  - `createdAt`, `updatedAt`: When the old system made or changed the row: its bookkeeping, not the workspace's.
  - `jobberWebUri`: The address of the client's page in the old system: its bookkeeping.
- **properties**: 10 fields, 0 with a place (none). Without:
  - `id`: The id in the old system: the import keeps it beside the record to know the row again, no field shows it.
  - `client`, `name`, `address_street1`, `address_street2`, `address_city`, `address_province`, `address_postalCode`, `address_country`, `isBillingAddress`: The workspace has no record type for the places a client has work done at, and a contact has no address.
- **requests**: 12 fields, 3 with a place (title → deal.name, requestStatus → deal.stage, client → deal.contact). Without:
  - `id`: The id in the old system: the import keeps it beside the record to know the row again, no field shows it.
  - `source`: A deal has no field for where it came from.
  - `property`: The workspace has no record type for the places a client has work done at, so nothing can be linked.
  - `contactName`, `companyName`, `email`, `phone`: The client of the request holds it, and `client` leads there.
  - `createdAt`, `updatedAt`: When the old system made or changed the row: its bookkeeping, not the workspace's.
- **quotes**: 18 fields, 6 with a place (title → quote.notes, message → quote.notes, quoteStatus → quote.status, client → quote.contact, request → quote.deal, sentAt → quote.issued_on). Without:
  - `id`: The id in the old system: the import keeps it beside the record to know the row again, no field shows it.
  - `quoteNumber`: The workspace numbers its quotes itself, and nobody can write a number.
  - `property`: The workspace has no record type for the places a client has work done at, so nothing can be linked.
  - `amounts_subtotal`, `amounts_discountAmount`, `amounts_taxAmount`, `amounts_depositAmount`, `amounts_total`: The workspace works out the total of a quote from its lines and takes no other; the sum before tax, the discount, the tax and the deposit of a whole quote have no field.
  - `discount_rate`, `discount_type`: A discount on a whole quote has no field; only a line has one.
  - `createdAt`, `updatedAt`: When the old system made or changed the row: its bookkeeping, not the workspace's.
- **quote_lines**: 12 fields, 5 with a place (quote → quote_line.quote, name → quote_line.product, description → quote_line.description, quantity → quote_line.quantity, unitPrice → quote_line.unit_price). Without:
  - `id`: The id in the old system: the import keeps it beside the record to know the row again, no field shows it.
  - `totalPrice`: The workspace works out the amount of a line from quantity and price.
  - `category`: A line has no field for its category.
  - `taxable`: A line has no field for tax.
  - `optional`, `recommended`: A line has no mark for what a client may choose or is advised to take.
  - `textOnly`: A line has no mark for a text without a price.
- **jobs**: 17 fields, 0 with a place (none). Without:
  - `id`: The id in the old system: the import keeps it beside the record to know the row again, no field shows it.
  - `jobNumber`, `title`, `instructions`, `jobStatus`, `jobType`, `billingType`, `client`, `property`, `quote`, `request`, `startAt`, `endAt`, `completedAt`, `total`: The workspace has no record type for jobs.
  - `createdAt`, `updatedAt`: When the old system made or changed the row: its bookkeeping, not the workspace's.
- **visits**: 15 fields, 0 with a place (none). Without:
  - `id`: The id in the old system: the import keeps it beside the record to know the row again, no field shows it.
  - `title`, `instructions`, `startAt`, `endAt`, `allDay`, `isComplete`, `completedAt`, `visitStatus`, `job`, `client`, `property`, `invoice`, `assignedUsers`: The workspace has no record type for visits: its bookings are times that clients book, without a link to a client or a job.
  - `createdAt`: When the old system made or changed the row: its bookkeeping, not the workspace's.
- **invoices**: 20 fields, 0 with a place (none). Without:
  - `id`: The id in the old system: the import keeps it beside the record to know the row again, no field shows it.
  - `invoiceNumber`, `subject`, `message`, `invoiceStatus`, `issuedDate`, `dueDate`, `receivedDate`, `client`, `jobs`, `amounts_subtotal`, `amounts_discountAmount`, `amounts_taxAmount`, `amounts_depositAmount`, `amounts_tipsTotal`, `amounts_paymentsTotal`, `amounts_invoiceBalance`, `amounts_total`: The workspace has no record type for invoices.
  - `createdAt`, `updatedAt`: When the old system made or changed the row: its bookkeeping, not the workspace's.
- **users**: 9 fields, 0 with a place (none). Without:
  - `id`: The id in the old system: the import keeps it beside the record to know the row again, no field shows it.
  - `name_first`, `name_last`, `name_full`, `email`, `phone`, `status`, `isAccountOwner`, `isAccountAdmin`: A colleague is a member of the workspace and is invited there, not a record; who is who the import settles by itself.
- **client_notes**: 4 fields, 2 with a place (client → note.contact, message → note.body). Without:
  - `id`: The id in the old system: the import keeps it beside the record to know the row again, no field shows it.
  - `createdAt`: When the old system made or changed the row: its bookkeeping, not the workspace's.

### Google contacts

- **contacts**: 36 fields, 8 with a place (givenName → contact.first_name, middleName → contact.first_name, familyName → contact.last_name, email → contact.email, phone → contact.phone, organization → contact.company, jobTitle → contact.job_title, memberships → contact.tags). Without:
  - `contact_source_id`, `resourceName`: The id in the old system: the import keeps it beside the record to know the row again, no field shows it.
  - `displayName`: The same name again, put together for show: its parts hold it.
  - `honorificPrefix`, `honorificSuffix`: A contact has no field for what stands before or after the name.
  - `nickname`: A contact has no field for a nickname.
  - `emailAddresses`: A contact has one e-mail address, and `email` holds the main one; there is no place for the others.
  - `phoneNumbers`: A contact has one telephone number, and `phone` holds the main one; there is no place for the others.
  - `department`: A contact has no field for a department.
  - `organizations`: A contact has one company and one job title, and `organization` and `jobTitle` hold the main ones.
  - `address`, `streetAddress`, `extendedAddress`, `poBox`, `postalCode`, `city`, `region`, `country`, `addresses`: A contact has no address.
  - `birthday`, `birthdayText`: A private matter: a birthday is not taken along unasked.
  - `note`: A contact has no field for remarks: here each is a record of its own, and a row becomes one record.
  - `url`, `urls`: A contact has no field for a web address.
  - `events`: A private matter: anniversaries and other days of a person's life.
  - `relations`: A private matter: who a person is married or related to.
  - `userDefined`: Fields a person made up, several in one text: a contact has no field for them.
  - `updateTime`: When the old system made or changed the row: its bookkeeping, not the workspace's.
- **contact_groups**: 5 fields, 0 with a place (none). Without:
  - `resourceName`: The id in the old system: the import keeps it beside the record to know the row again, no field shows it.
  - `name`, `groupType`, `memberCount`: A label is a tag of the contacts that have it, and `memberships` of each contact brings it; the workspace has no record type for the label itself.
  - `updateTime`: When the old system made or changed the row: its bookkeeping, not the workspace's.

### Microsoft contacts

- **contacts**: 53 fields, 8 with a place (givenName → contact.first_name, middleName → contact.first_name, surname → contact.last_name, email → contact.email, phone → contact.phone, companyName → contact.company, jobTitle → contact.job_title, categories → contact.tags). Without:
  - `id`: The id in the old system: the import keeps it beside the record to know the row again, no field shows it.
  - `parentFolderId`, `folder`: The folder of the address book: how the old system keeps its rows, and a contact has no field for it.
  - `displayName`, `fileAs`: The same name again, put together for show or for sorting: its parts hold it.
  - `nickName`: A contact has no field for a nickname.
  - `initials`: The first letters of a name whose parts are there.
  - `title`: The form of address (Mr, Dr), not the work a person does: a contact has no field for it.
  - `generation`: A contact has no field for what stands after the name.
  - `yomiGivenName`, `yomiSurname`, `yomiCompanyName`: How a name is read in Japanese: a contact has no field for it.
  - `emailAddresses`: A contact has one e-mail address, and `email` holds the main one; there is no place for the others.
  - `mobilePhone`, `businessPhones`, `homePhones`: A contact has one telephone number, and `phone` holds the main one, the mobile before the others; there is no place for the rest.
  - `businessStreet`, `businessCity`, `businessState`, `businessPostalCode`, `businessCountryOrRegion`, `homeStreet`, `homeCity`, `homeState`, `homePostalCode`, `homeCountryOrRegion`, `otherStreet`, `otherCity`, `otherState`, `otherPostalCode`, `otherCountryOrRegion`: A contact has no address.
  - `department`: A contact has no field for a department.
  - `officeLocation`: A contact has no field for the office a person sits in.
  - `profession`: A contact has no field for a profession; `jobTitle` holds the work the person does.
  - `businessHomePage`: A contact has no field for a web address.
  - `manager`, `assistantName`: A contact has no field for the people around it at work.
  - `spouseName`, `children`: A private matter: the family of a person is not taken along unasked.
  - `imAddresses`: A contact has no field for chat addresses.
  - `birthday`, `birthdayText`: A private matter: a birthday is not taken along unasked.
  - `personalNotes`: A contact has no field for remarks: here each is a record of its own, and a row becomes one record.
  - `createdDateTime`, `lastModifiedDateTime`: When the old system made or changed the row: its bookkeeping, not the workspace's.
- **contact_groups**: 7 fields, 0 with a place (none). Without:
  - `id`: The id in the old system: the import keeps it beside the record to know the row again, no field shows it.
  - `displayName`, `notes`, `categories`, `members`: The workspace has no record type for a list of contacts.
  - `createdDateTime`, `lastModifiedDateTime`: When the old system made or changed the row: its bookkeeping, not the workspace's.

"None" to look at twice: remarks of a Google or Microsoft contact and of a Pipedrive activity are lost, since a contact and a task have no field for a text. A new field would hold them; that is a choice for the template, not for a list.

## For TIMPSC and TIMPC

- A plan by a profile comes from the same call and the same run (`startPropose`, job `intake.propose`), in the last slice; nothing has to be asked for. It comes for uploaded files of a known export when the workspace has the CRM template; for a connected project from S05c on.
- Against a plan by the rules it leaves out on purpose what the profile leaves out: `open` names such tables as `type_unknown`, and known columns without a field as `column_unmatched`. So `open` does not mean "not understood", and a turn of the model is asked about them too.
- `plan_checks` is as empty as after the rules, and all tables stand in `stillToAsk`. The answer does not say which profile made the plan.

## For S05c

- `compare` calls anything at a "none" wrong, a new field too, and a new field in place of an existing one. Several columns joined into one field each reach their place (`givenName` with `middleName`, `title` with `message`, `stage_id` with `status` as `override` writes them).
- The amount's currency is `value_currency`; `currency` of a deal says the same and is "none".
- Jobber's `sentAt` is a time and `issued_on` a day: the format `yyyy-MM-dd'T'HH:mm:ss'Z'` reads it, with or without thousandths; `yyyy-MM-dd` does not.

Rule 14: nothing outside the repository was searched (platform-specific code), no package added, no file copied. Used from here: `matchProfile`, `planFromProfile`, `profileSchema`, `normalizeHeader`, `rankWork`, `typedWork`, `loadConfigInput`, `isNotProvisioned`, the source kit and its four fakes, `crmTargets`, the fixture exports, and the pattern of TIMPC's `template-setup.ts` for handing a template's data to the server.

Deviations:
- Where a workspace has profiles, a project too wide for the rules is refused only after its tables were read: their columns say whether a profile knows them. Without profiles it is refused before, as until now. The reading is bounded as before (32 MB).
- The work by a profile is counted from above (every header of a table it knows, and the names it adds as if a header were like them), so near the bound a project may go to the rules though the profile would just have fitted.
- `connected.ts` exports the profiles under the id of the template, so that each entry needs one import and one call.
- All four new names of tests of the proposal are in `propose-job.test.ts`; `propose.test.ts` is about the model's turn and did not change.
- `tools/rehearse/worker.ts` and the tools of the KPI also call `registerServerJobs`. They are test harnesses, so I did not wire them: the rules plan there.
- While writing I ran single titles with `gate.mjs locked pnpm exec vitest run …`, to see messages.
- Choices the brief left open are in `docs/DECISIONS.md`, section of the track (five lines).
- `autobuild/state.json` was already changed when I began; I did not touch it.

Skipped: none. Only fakes were used; there was no live check to run.
