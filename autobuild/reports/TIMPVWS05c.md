STATUS: DONE

# TIMPVWS05c · The profiles of four connected platforms

New: `templates/crm/intake/connected/{pipedrive,jobber,google_contacts,microsoft_contacts}.json`, `packages/server/test/intake/connected/profiles.test.ts`, `tools/seed/crm-connected.test.ts`. Changed: `templates/crm/intake/connected.ts` (10 lines added, 1 removed), `templates/crm/intake/README.md` (the head, one paragraph, four sections), four lines in `docs/DECISIONS.md`. No server code, no list and no protected file was changed.

## Done when

1. **`profiles.test.ts` passes; `figures KIMP1-profiles` ends well.** `KIMP1:`, `taken:` and `links:` for each of the four sources, `applied:` for each, and `own profile only:`.
   - `node autobuild/steps/timpvw-gate.mjs tests --wait 500 <files of 2 and 3 below> 50 'KIMP1:>=4' 'own profile only:' 'taken:>=4' 'links:>=4' 'applied:>=4' 'wired:>=3' 'static:>=12' 'readme:>=12'` → `749 tests passed`, `timpvw-gate tests ok`
   - `node autobuild/steps/timpvw-gate.mjs figures KIMP1-profiles` → `timpvw-gate figures ok`
2. **`crm-connected.test.ts` checks the four files; the existing seed tests and S05's `wired:` pass unchanged.** In the command of 1: in `packages/server/test/intake/` the folder `connected` and `propose-job`, `propose`, `whole-path`, `plan`; `tools/seed/crm-{connected,exports-run,exports-score,exports,profiles,seed}.test.ts`, `tools/seed/template-intake.test.ts`, `tools/kpi/test/crm-exports.test.ts`, `tools/checks/test/neutral-words.test.ts`. The step's own gate command (six files, at least 50) → `227 tests passed`, run before the last edit of `profiles.test.ts`; all its files are in the later run of 749.
3. **The numbers**, below.
4. **`static` exits 0.** `node autobuild/steps/timpvw-gate.mjs static` on the final code → typecheck, lint and check each `exit 0`, `timpvw-gate static ok`.

Also `paths` (the step's three patterns) → `ok`, and `lines 12 templates/crm/intake/connected.ts` → `ok`. No whole `pnpm verify`, as the brief says. `green B` is the track session's.

## KIMP1

| Platform | Standard fields | With a place | Mapped | Share | Wrong |
|---|---|---|---|---|---|
| Pipedrive | 107 | 54 | 52 | 96.3 % | 0 |
| Jobber | 142 | 35 | 35 | 100 % | 0 |
| Google contacts | 41 | 20 | 19 | 95.0 % | 0 |
| Outlook contacts | 60 | 39 | 39 | 100 % | 0 |

With a place and not mapped, by name (the test asserts exactly these):

- Pipedrive `activities.lead_id` and `notes.lead_id`: they lead to a deal as `deal_id` does, but to rows of another table, and one field of a plan reads one table. The link to a lead stays open.
- Google `contacts.urls`: a list of addresses as one JSON text; a field for one address would refuse every value. No field was written to count it. Google stands at the bound with nothing to spare.

## What the tests hold beyond `compare`

`compare` does not look at values, so `applied:` applies each plan to every row of the fake and states owners, links, amounts, currencies, days and times against the fake's rows. `links:` wants every link to find a row of the object it points at. Refused texts over all rows:

- Pipedrive, Jobber: none.
- Google: one, `0701-74 06 05`. The vendor gives no international form for it, and the test reads it in a US workspace.
- Outlook: only `businessPhones` and `homePhones` lists with two numbers (`invalid_phone`); the fake's one list of one number is read.
- One Pipedrive link finds nothing, because no note of the fake names an organization (the test asserts that the column is empty).

## What a customer will see (no list shows it)

- Stages and pipelines of Pipedrive arrive as ids (`21`, `1`) until TIMPC puts the names in; an open deal gets a new stage of that id.
- A Jobber client without a last name (a company without a person) is refused, and so is a contact without a surname from the address books.
- Jobber clients get no service address: those are rows of `properties`, left out.
- Whole lists (`emails_all`, `phones_all`, `emailAddresses`, `userDefined`) are JSON text in one field; the text of Pipedrive notes stays HTML.
- The vendors' column names are those of the sources, which no live account has confirmed.

## Rule 14: what was looked for and used

Nothing outside the repository was searched (platform-specific data and tests), no package added, no file copied. Used from here: `matchProfile`, `planFromProfile`, `detectColumns`, `applyPlan`, `profileSchema`, `loadDictionary`, `normalizeHeader`, `profileIssues`, `groupIds`, `valueKey`, `crmTargets`, `crmProfiles`, S05's `compare` and lists, the source kit with its four fakes, `setTemplateProfiles`, `profilesFor`, `objectsTaken`, `crmWorkspace`, and the keys and labels of the new fields of the profiles for files.

Deviations:
- A lead of Pipedrive gets the stage `lead` by a constant field. No list asks for it; without it every lead is refused, since a deal needs a stage (`docs/DECISIONS.md`).
- The profile of Pipedrive names `owner_id` and `priority` of activities, which the fake's list of fields has not (the S05 review asked for it). No test reads a value through these two fields.
- Choices the brief left open: the quote statuses of Jobber that become ours; `title` and `message` both in `quote.notes`; two new words in the README, `none: no place` and `none: open` (`docs/DECISIONS.md`).
- `crm-connected.test.ts` has its own smaller README reader and owner, option and label checks: those of `crm-profiles.test.ts` are not exported, and that file had to pass unchanged. It does not ask for the sentence on real export files or check the `From` column against the vendor notes; `From` names the source file.
- While the other worktree's whole run was at work I ran `biome check --write` on my paths and three scripts of a few seconds with `tsx` (field types, date detection, the template check of the four files). No test, typecheck, lint or `static` ran then.

Skipped: none. Only the fakes were used, as the brief says.
