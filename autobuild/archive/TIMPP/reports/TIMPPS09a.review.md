# TIMPPS09a · review

The builder's repairs hold: no noted name lost its place, every new field is one of the list, and won and lost are right. Four things were changed. No frozen contract file changed.

Every column called "from memory" here is my knowledge of the vendor or the builder's, not a checked fact: no vendor page could be reached and there is no real export.

## Found and changed

1. **Medium: the old system's own columns still became new fields.** The builder found that an unnamed filled column is made a field, but named mostly private ones. Tried with a Salesforce lead: `PhotoUrl`, `CleanStatus`, `LastViewedDate` and `Latitude` each became a field. Now named from memory as `system`:
   - Salesforce accounts, contacts, leads, opportunities: map places, picture, state of cleaning, last look, counters of a sale.
   - Pipedrive people, organizations, deals: next activity, and the counts of deals, activities and messages in the list views.
   - Zoho CRM: `Exchange Rate`, and `Currency` of contacts.
2. **Medium: four left-out tables were known by headers other programs use too.** A user list with `Username` and `IsActive` made an upload Salesforce; `Quote Number` with `Quote Stage`, or `Call Start Time` with `Call Type`, made it Zoho CRM. Such a table was then left out. Salesforce users now also need `TimeZoneSidKey` or `UserType` (both in the note), Zoho calls and quotes `Record Id`. Jobber's recurring jobs now need `Job #` in place of `Client name`, whose exact header the note does not have.
3. **Medium: the repairs had no test.** The builder tried some by hand and says the other new names were not tried. Added to `tools/seed/crm-profiles.test.ts`:
   - six `from memory: …`: small invented CSV files read, recognised, planned and applied, with every value compared. They cover HubSpot's won and lost flags, opt-outs, private columns, Pipedrive's own ids, Zoho's `Potentials`, `Full Name` and revenue currency, and the left-out tables.
   - six `look-alike: … of another program`: foreign tables no profile may take.
   - On the profiles before this step all twelve fail; on the builder's, six fail (three of each kind).
   - `tools/seed/crm-exports-run.ts` now exports its constant `WORKSPACES` for them; nothing else changed there.
4. **Low: README.** The lines for the above; `Contact Name` of Zoho deals and tasks is marked as read only without the id column; Jobber's four `Receives automatic …?` switches are explained.

Three lines were added to `docs/DECISIONS.md`.

## The builder's fixture findings, decided

- `SystemModstamp` missing on the Salesforce `User`, `Case` and `Event` fixtures: left. Finding 2 closes the gap with a column the user fixture has.
- Jobber's `Receives automatic …?`: `-system` stays. They steer messages Jobber sends; refusing a visit reminder is not refusing e-mail. They are listed as open.
- `HasOptedOutOfFax` of a lead and the opt-outs of a person account: left. The rules make a field of them, so none is lost, and the README says so.
- Names from memory stay out of the fixtures and the list, so KIMP1a measures only what the notes know. The new tests prove them instead.
- Pipedrive leads: no headers are known, so there is still no table.

## Checked, no change needed

- Every group, field, reason and override of the seven profiles against the list; for HubSpot, Pipedrive, Salesforce, Zoho CRM and Jobber also against the header sections of the notes. For Google and Outlook I read the profiles and this step's changes, not their notes again.
- Side tables of the exports, tried through the planner: 14 of Salesforce (products, price books, sale lines, contact roles, files, orders, contracts, roles and others), 6 of Zoho CRM and Jobber's price list. None becomes a record.
- Salesforce opportunities without `IsWon` and Zoho deals without `Closing Date` go to the rules: accepted, a lost sale that was won is worse.
- Pipedrive's `No consent` read as opted out: accepted, the careful reading.

## Known, not changed

- A Zoho file of users, tried with invented headers, would become contacts. The note has users only in the API, not in the backup, so no table was made up. One real backup settles it.
- An export of all HubSpot properties still brings many new fields; the answer belongs in the rules (the builder's note for the chain session).
- Most new `system` names stand in the profiles and README only; the tests cover a sample of them.

## Checks run

- All checks of the step in `autobuild/plan.json`: exit 0, among them typecheck, lint, check, the three test files with every title, and `timpp-noted.ts profiles` over the seven systems.
- KIMP1a unchanged: recognised, rows and columns 100 %, wrong 0, for each system.
- The full `pnpm verify` was **not** run: TIMPP-DETAILS A tells reviewers of this track not to, and the brief leaves it to TIMPPS07b.
