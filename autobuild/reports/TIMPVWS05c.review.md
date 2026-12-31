# Review of TIMPVWS05c · The profiles of four connected platforms

Two problems found, both put right. No frozen contract file and no protected path was changed.

## Problems

1. **A contact could be lost for a long list (medium, fixed).** `emails_all`, `phones_all`, `emailAddresses`, `phoneNumbers` and `imAddresses` are whole lists as JSON text and go into fields of type `text` (`more_emails`, `more_phones`, `chat`). The record store refuses a `text` over 500 characters (`packages/records/src/model/values.ts`), and by `docs/design/part-40-core.md` 5.3 a refused value skips the row. By the entries the sources write, about seven telephone numbers reach that length. The eight fields now have `maxLength: 500`: the list alone is left out, named in the row as `too_long`, and the contact comes in. The profiles for files have no JSON lists and stay as they are. TIMPVWS05d replaces the lists by columns.
2. **Two mapped fields and one amount no test read (low, tests added).** `owner_id` and `priority` of Pipedrive's activities, which the builder's report names as untested, and the annual revenue, employees, tags and owner of an organization. All were right.

## Files changed

- `templates/crm/intake/connected/{pipedrive,jobber,google_contacts,microsoft_contacts}.json`: `maxLength` on two fields each
- `templates/crm/intake/README.md`: what becomes of a list that is too long, in the four sections
- `packages/server/test/intake/connected/profiles.test.ts`: nine tests `beyond the fake:`, an organization in `applied: pipedrive`
- `docs/DECISIONS.md`: one line in the section of the track
- `autobuild/state.json` was already changed when I began; I did not touch it.

## What I checked

- **Every reference, owner, amount and time against the source files**, not the tests: links and people go by the vendor's ids to the right object; `value_currency` is the column the source writes beside the amount; Jobber and Pipedrive's annual revenue name no currency, so the workspace's is taken; times come with `Z` from `isoTime`, so the zone of `won_at` and `lost_at` cannot shift them.
- Keys, types and labels of the new fields against the profiles for files; options against the template; separators of labels, tags, categories and groups (`|`) against `choiceCell`; that a custom field named like a standard one goes to the rules, since the standard column stands first.
- `connected.ts` names the four; the README's head says what the brief asks; no file is copied, so `THIRD_PARTY.md` needs no row.
- **Checks taken out or data made wrong, 17 times, each seen to fail a test, then put back** (checksums equal): owner by e-mail, `ownerId` gone, link by name, link to another object, currency fixed, the lead's stage gone, `won`/`lost` gone, the quote's day from another column, another label, a foreign word joined to a stage, birthday mapped, no `maxLength`, priority gone, a table known by its id alone, a README row gone, a reason changed, a source not named in `connected.ts`.

## Left as it is, for the track session

- Jobber's `issued_on` is the day in UTC: a quote sent in the evening in America gets the next day. The `date` transform has no zone; the README says it.
- Archived leads and archived open deals of Pipedrive come in as open deals, the leads in the stage `lead`: the list gives `is_archived` no place.
- A client of Jobber without a last name, a company for example, is refused, as from the vendor's file. For a field service that can be many clients.
- Stages and pipelines of Pipedrive come as ids until their names are put in.

## Commands

- `node autobuild/steps/timpvw-gate.mjs tests --slow --wait 500 <the files of the step's report> 50 'KIMP1:>=4' 'own profile only:' 'taken:>=4' 'links:>=4' 'applied:>=4' 'beyond the fake:>=9' 'wired:>=3' 'static:>=12' 'readme:>=12'` → `758 tests passed`, `timpvw-gate tests ok`
- `node autobuild/steps/timpvw-gate.mjs figures KIMP1-profiles` → `timpvw-gate figures ok`; Pipedrive 52 of 54, Jobber 35 of 35, Google 19 of 20, Outlook 39 of 39, as before
- `node autobuild/steps/timpvw-gate.mjs static` → typecheck, lint and check `exit 0`, `timpvw-gate static ok`
- No whole `pnpm verify`: the brief leaves it to the track session.

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `autobuild/PLAN_REVIEW.md`
- `autobuild/SPEC.md`
- `autobuild/plan.json`
