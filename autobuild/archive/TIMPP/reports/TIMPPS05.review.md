# TIMPPS05 · review

Both profiles, `profileIssues` and the README match the brief, the notes and `timpp-noted.json`. No fault was found in the profiles themselves. Two gaps were found in the test every later profile relies on; both are closed. No frozen contract file changed.

## Found and changed

1. **Medium: a guessed joining of stages passed every test.** With `Decision maker bought-in` mapped to `negotiation` in `hubspot.json`, all tests of `crm-profiles.test.ts` and `crm-exports-run.test.ts` stayed green: the map is valid for `planIssues`, and one wrong column stays above the 95 % target. TIMPP-DETAILS D forbids it. Added `options:` (a `stage` or an `industry` maps only words equal to the option's label, won and lost apart) and a `broken:` case for it.
2. **Medium: a link looked up in the wrong column passed every test.** With the organization of Pipedrive's people looked up among ids instead of names, no link would be made at the load, and nothing failed: the score compares the key of a link, never the column it is looked up in. Added `links: <export>` (each link of the plan finds at least one key in the table it points at) and a `broken:` case.

Files changed: `tools/seed/crm-profiles.test.ts` (added tests only, nothing loosened) and one line in `docs/DECISIONS.md`. In the fixtures of Salesforce and Zoho every expected link has at least one key among the ids of its table, so `links:` can be met in TIMPPS06.

## Checked

- Nine damaged copies of the two profiles, one at a time: seven failed the builder's tests, the two above only the new ones. The profiles were restored after each.
- Hand-made exports through the whole plan: owners written as names (left open), `won` in lower case, a deleted deal, a lost deal without a stage, activities without `Deal - ID`, contacts without `Company name`, line items (left out). All did what the README says.
- Required groups against Zoho's and Salesforce's headers, aliases against the notes, reasons and [M] marks against the list, template labels against the maps.

## Known, not changed

- When `Website URL` is in the file but empty, the domain name is not used and is listed as open. The same holds for `Person - Email` beside `Person - Email - Work`. This is rule 2 of TIMPPS02b (an alternative is chosen by the column, not by its cells).

## Checks run

- All nine checks of the step in `autobuild/plan.json`: exit 0 (first check: 287 tests, every label counted).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run again after these changes: TIMPP-DETAILS A tells reviewers of this track not to. The builder's report states `exit 0` for the state before them.
