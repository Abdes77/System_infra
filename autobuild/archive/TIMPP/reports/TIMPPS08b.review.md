No changes needed.

The step's diff is its report and the orchestrator's `autobuild/state.json`; no code, fixture, profile or test changed. So I checked the report's claims against the tree, by running them again and with two throwaway scripts (not kept).

## Checked

- **The figures.** `crm-exports.ts --print --gate` exits 0. Its `READINGS` line equals the one in the report, and so do the figures per system, the limits and the missing required fields.
- **Every file is read.** 14 exports, 27 files, 41 tables, `unread` 0 for each. The zips of Salesforce (9 tables) and Zoho CRM (7) go through `readSource`. `1a read:` compares names, order, headers and cells without converting either side.
- **The way out for unread files** is unused, and `--gate` fails when one is used (`passes` in `tools/kpi/crm-exports.ts`, `gate:` test).
- **No system takes another's table.** Each of the 41 tables alone against all eight profiles gives the expected answer, and no foreign profile alone fits any table. With tables and profiles in reverse order every export is recognised the same way.
- **The 82 rows the store will refuse.** The scorer takes this number from the fixtures' expected values, not from the run. I counted it from what `applyPlan` really gives: also 82, with the same missing fields row by row.
- **The builder's full verify.** `.tmp/timpp-verify.log` ends with `verify: ok in 1526.8 s` and `exit 0`; 1635 files and 65935 tests passed, 48 skipped. Its JSON result has no skipped test in this track's files.
- **The reader fault** (`URL:http\://…` in a vCard) is still there as reported: `unescaped` in `packages/intake-files/src/vcard.ts` does not know `\:`. No fixture has such an address, so no figure depends on it. It stays with the chain session, since the package is not this track's.
- **Scope and rules.** No frozen contract file changed, no copied file, no weakened test, no secret.

## Runs

- All checks of the step in `autobuild/plan.json`: exit 0.
- `packages/intake/test`, `packages/intake-files/test`, `crm-exports-run.test.ts`, `crm-profiles.test.ts` and `tools/kpi/test/crm-exports.test.ts`: 56 files, 3555 tests passed.
- The full `pnpm verify` was not run again: TIMPP-DETAILS A forbids it to the reviewer, and nothing changed since the builder's run except reports and state.

## What the figures do not show

As the report says: 100 % means that the profiles agree with our own invented files. No real export file was available.
