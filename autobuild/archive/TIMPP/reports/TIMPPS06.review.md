# TIMPPS06 · review

The mapping of both profiles matches the brief, the notes and `timpp-noted.json`. Which table is which was wrong for several tables of a full Salesforce backup, and the fault the builder reported in our own code was real. Everything found is changed. No frozen contract file changed.

## Found and changed

1. **High: Salesforce users, campaign members, quotes and orders became contacts and companies.** Seen by running `matchProfile` on fuller header lists: a `User` table with `AccountId` (a customer portal adds it) and a `CampaignMember` table with `AccountId` were taken as contacts; `Quote` and `Order` (both have `Name`, `BillingCity`, `SystemModstamp`) as accounts; `FeedItem` as notes. The fixtures hold only a short `User` table and none of the others, so every test passed. The brief says that old staff must never become contacts. Accounts now also need `Website`, contacts `MailingCity`, notes `IsPrivate`. Users, campaign members and quotes are left out as meant; orders and feed posts are not recognised. Tests: seven `look-alike: salesforce …`.
2. **Medium: a Zoho export without `.id` columns was not recognised.** Accounts, contacts, leads and tasks required the owner's `.id` header, which the note could not confirm, so the links by name the brief asks for could hardly ever be used. Accounts, leads, tasks, vendors and campaigns are now known by the owner's name column, contacts by `Account Name` (HubSpot has a `Contact owner` too). Test: `by name: …`, the Zoho fixture without its `.id` columns.
3. **Medium: any price list was left out as Zoho products.** `Product name` with `Product code`, or `From`, `To`, `Host`, was enough, from whatever system. `Record Id` is now required there, and for vendors and campaigns. Test: one more `none: …`.
4. **Medium: the fault in `packages/intake/src/profile-plan.ts` reported by the builder.** An open sale without a stage (`0 | 0`) gave `unknown_option`. It now gives no value and no issue: `other` is `empty` when such a row is there and no combination is lost, else `error` as before. Rule 3 of TIMPPS02b says `other` is always `error`; the difference is in `docs/DECISIONS.md`. Test: one more `plan: …`.
5. **Low: README.** Names marked [M] in the Salesforce note (`RecordTypeId`, `CurrencyIsoCode`, person account and state and country code columns) stood there without the mark. `WhoId` of a task may name a lead, for which a task has no field: now in `mixed-ids`. The texts on recognising follow points 1 to 3.

Files changed: both profiles, `templates/crm/intake/README.md`, `packages/intake/src/profile-plan.ts`, `packages/intake/test/profile-plan.test.ts`, `tools/seed/crm-profiles.test.ts` (tests only added), three lines in `docs/DECISIONS.md`.

KIMP1a after the changes: `salesforce` and `zoho-crm` both recognised 100 %, wrong 0, rows 100 %, columns 100 % (Salesforce was 97.7 %). The figure of 97.7 % in the builder's report is that of the state before.

## Checked, no change needed

- Won and lost: `IsWon` before `IsClosed`, `1` and `true`; Zoho's three closing stages, also written `Closed-Lost to Competition`.
- Links by id and by name, owners, currency, opt-outs, and the converted and private fields.

## Known, not changed

- The header lists of the look-alike tables come from the note (2.4) and, for `AccountId` of users and campaign members, `Order` and `FeedItem`, from memory of the API. No real export was available.
- An export made without `Website`, `MailingCity` or `IsPrivate` is not recognised for that table and goes to the rules; the README says so.

## Checks run

- All seven checks of the step in `autobuild/plan.json`: exit 0.
- All tests of `packages/intake`: 3164 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was **not** run after these changes: TIMPP-DETAILS A tells reviewers of this track not to. The builder's `Verify: exit 0` is for the state before them; the next full run covers them.
