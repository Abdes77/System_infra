# LEFT OUT OF TRACK TIMPVW, kept for the day the pause ends: further addresses and numbers of Pipedrive and Jobber

Not a step of this run. The owner paused the live connections to Airtable, monday.com, Notion, Pipedrive, Jobber, Salesforce, Zoho and ServiceTitan (board order 984 point 1, 26 December 2026).
The half for Google and Outlook contacts is step TIMPVWS05d; what is below for Pipedrive and Jobber (Jobber's service address with it) is left out.
Before any of them is switched on, this is built first. The text below is the brief as chain D wrote it on 30 December 2026.

# TIMPVWS05d · No less than the file: further addresses and numbers

## Outcome

A customer who connects an account gets no less than one who uploads that vendor's file: the second and third e-mail address and telephone number, further postal addresses and Jobber's service address come as columns of their own that a field can hold. No record gets JSON as its text, and what still has no place is named to the person.

## Read

- autobuild/reports/TIMPVWS05.review.md, "For S05c" ("Mapped, and still not what a customer expects"); the reports of S05c and S05b
- packages/server/src/intake/sources/{pipedrive,jobber,jobber-fields,google_contacts,microsoft_contacts,microsoft-contacts-parts}.ts: the standard fields and `listCell`; sources/define.ts (`SOURCE_LIMITS`, notices); their tests and the fakes in packages/server/test/intake/sources/fakes/
- templates/crm/intake/profiles/{pipedrive,jobber,google-contacts,outlook-contacts}.json and tools/seed/crm-new-fields.ts: which new field a file gives each of these, by key, type and label
- docs/design/part-40-vendors/jobber.md, the rows "Clients" and "Properties" and what a query costs

## Owns

- The four sources above, their fakes and tests; the four files of `templates/crm/intake/connected/`; the four lists in `test/intake/connected/expected/`; `expected.test.ts` and `profiles.test.ts`

## Do not change

`sources/{run,define,wait}.ts`, the other four sources, `packages/intake`, the profiles for files, the record types of the template, `expected.ts`. No new kind of field.

## Interfaces

- **New standard columns** beside the main one, each a plain text, in the vendor's order without the main one: `<name>_2`, `<name>_3`, and `<name>_more` with all further ones divided by `, `. For e-mail addresses and telephone numbers of all four platforms; for the postal addresses of Google (`address_2`, `address_more`; `address_2` goes to `other_address`); for the links of Google (`url_2`, no third, `url_more`). The same value twice counts once. Microsoft keeps its business, home and other address as they are; `businessPhones` and `homePhones` give their first number, the others go into `phone_2`, `phone_3`, `phone_more`.
- **The raw lists** (`emails_all`, `phones_all`, `emailAddresses`, `phoneNumbers`, `addresses`, `urls`) stay columns of the source, since a plan made before may read them, and are "none" in the lists: "The same again: the columns beside it hold each one."
- **Jobber's service address**: clients get `serviceAddress` (one text, its parts joined by `, ` as the profile for files joins them) and `servicePropertyName`, of the first property that is not the billing address, else of the first one; `serviceAddresses_more` holds the rest. They come with the client in the same question, bounded, so that no page of clients asks a second time for each; the cost of the query stays within what the source waits for today, and the test shows it. An account that may not read properties gets the clients without them and a notice, not a refusal. A bounded list with more behind it is said by a notice.
- **Lists and profiles**: each new column has the place the profile for files gives it (`email_2`, `email_3`, `phone_2`, `phone_3`, `other_address`, `website_2`, the service address and the property's name); the columns `..._more` go to the new text fields `more_emails`, `more_phones` that the lists name today, and one without such a field is "none", its reason being that a contact has no field for more. Write the lists first, by this rule alone, then the profiles.
- **Nothing silent**: a column without a place that holds a value stands in the plan's `open` as every other one does. A test shows it for one of the `..._more` columns.
- No existing column changes its name, its type or its value.

## Working on this machine

- 4 processors, 15 GB, one PostgreSQL for all worktrees (`pg_ctlcluster 16 main start` first). **Tests run only through the gate**, which waits until no other test run
  is at work: `node autobuild/steps/timpvw-gate.mjs tests [--slow] <files or folders, comma between> 1`; other commands that test: `node autobuild/steps/timpvw-gate.mjs locked <command>`. When it says that nothing was run,
  start it again. Never `pnpm test` by hand, never `--project`. No foreground command over ten minutes: start it detached and read its log. A script you write to measure ends within about a minute.
- Format with `pnpm exec biome check --write <paths>`. `node autobuild/steps/timpvw-gate.mjs static` runs typecheck, lint and check.
- **No whole run.** Neither builder nor reviewer starts `pnpm verify`: the track session does, on the commit that holds this step with TIMPVWS05b.
- Lines for `docs/DECISIONS.md` go into a section of their own, "## Final build, track TIMPVW", before the last section of the file, never at its end; each line begins with the step's id.
- A test that changes something process-wide (environment, a registry, module mocks) undoes it at its end. Never touch `tools/test/count-baseline.json`. Never weaken a test or a check.
- Only the fakes: no live account, no real address, no secret. The repository is public: comments and reports describe no attack step by step.
- The report `autobuild/reports/TIMPVWS05d.md` has `Rule 14:` (what of this repository was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).
- **Reviewer:** for each refusal take its check out once, see its test fail, put it back. After a change: the tests of "Done when" and `static`; the review names every file changed.

## Done when

- the tests of the four sources pass with `more:` in a title for each of them (none, one, three and five entries, a repeated one, the main one not first) and `service address:` for Jobber (none, one, two, only the billing address, may not be read, more behind the bound)
- `lists:` and `KIMP1:` pass for the four; the 95 % holds and nothing is `wrong`; the report has the numbers before and after
- no field of a planned record gets a text that begins with `[` or `{` in the fixtures of the fakes: `no JSON:` for each of the four
- `all-sources.test.ts` passes unchanged but for the number of columns
- `static` exits 0

## Out of scope

A record type for properties; the pipelines' names (TIMPC); HTML in Pipedrive's notes; the other four sources.

## Note for the reviewer

Take the vendor's answer in each fake and follow one contact with five numbers to the record. Then look for the entry that is lost without a word.
