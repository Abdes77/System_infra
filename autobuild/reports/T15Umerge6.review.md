APPROVED

Review by reading of `a6bb6f0e26` (main `e7da8fba17`, TUI08) and `7377856762` (main `b7b7de539b`, bundle 12), and of case QU05.28 in `8719eea1bf`. No guard, case or limit of either side is lost or weakened.

## MUST

None.

## SHOULD

1. **The brief of T15US08, before that step starts** (`autobuild/steps/T15US08.md`; not a fault of the merge). Main's new check `tools/checks/automations-registered.mjs` refuses a schedule that `packages/server/src/automations/exceptions.json` does not name, and `packages/server/test/jobs/accounts.test.ts:181` holds the exact list of the jobs that wait. Consequence: with the schedule of `invoicing.taxRetry`, `pnpm check` and that test are red. Repair: both files in "Owns", and an entry of its own with a true reason (the job posts invoices, so it is not "housekeeping: decides nothing about a customer"). The merge report says the same.
2. **The run on GitHub decides about the whole.** For `7377856762` it had not finished when this was written (every test and browser part queued). The merge report lists what was not run here. For `a6bb6f0e26` every part was green except `browser (1)`, where the one failure was QU05.28 (below).

## Checked

- **Both merges, by script.** A file only one side changed is exactly that side's, in both merges. In the files both changed, the lines a side added that the result lacks are:
  - `a6bb6f0e26`: TUI08's own `autobuild/PLAN_REVIEW.md`, `SPEC.md` and `state.json` (this track keeps its own), and the count of open questions in `docs/OPEN_QUESTIONS.md`: 97 at the base, 103 and 100 on the sides, 106 now, which is right.
  - `7377856762`: two test titles joined into one that names all four keys, the two titles with counts in `tenant-tables.test.ts`, and three lines where only the end changed (`,` to `&&`, a comma in JSON).
  - No line that a side removed came back.
- **JSON files both changed** (catalogs, assistant texts, `client-role.extras.json`, `contract-frozen.json`, `server/package.json`), joined three ways by key: no difference from what the two sides ask, and no key twice.
- **Count baseline.** No file of either side is missing, and no file has fewer tests or more skipped ones than on either side. Names that are gone: the retitled ones, the group titles of `cross-cutting.test.ts` (ranges of procedures), and two of `billing/webhooks.test.ts` that main's own baseline still held. Isolation cases that left `procedures.test.ts` or `procedures-2.test.ts` stand in the other files of that family.
- **Migrations.** 1520, 1521 and 1540 to 1544 are ours; 5980 to 5989 and 4400 to 4402 are main's. No number, table or function is touched by both sides.
- **Tenant isolation.** `isolation/world.ts` has main's row of `automation_units` and all of our invoices, payment and US entity. The inputs of the platform functions and of the jobs, the kinds of restore (68, 75, 8, 9, 2), the export columns and the delete of a tenant hold both sides.
- **Sign-in and permissions.** Main's closed workspaces (`tenants.mine`, the hand-off) and signup are main's text unchanged; ours does not touch them. Our action keys `post` and `pay`, the allow-list of system importers and the assistant's rule that a post names its total are unchanged; main's rule for `settings.module.list` is there.
- **Money.** Main's billing files (checkout once, order of events, clock, trial guards in `allowance.ts`) are main's unchanged; our `invoicing/**` is ours unchanged. The classification of procedures for a read-only workspace holds the invoicing reads.
- **Features.** The four new keys are off for tenants by default and left out of the standard plan of the tests, in both places that hold that list.
- **Main's new checks.** Our branch adds no schedule and no file that asks a model, so `exceptions.json` needs no line now.

## QU05.28 (`e2e/a11y/formulas.spec.ts:723`)

It asks no less than before. The product is unchanged: `RulesEditor` has always shown stored rules without the feature and hidden itself only when there are none. The CRM template now gives `company` one rule (the country code), so the old expectation "no rules editor at `company`" was no longer true of the data.

- New: at `company` exactly one rule is shown, and the section has no button. Add, edit and remove are all buttons, so this covers every way to write one.
- Kept: no rules editor at a type without rules, no formula section in the form for a new field, no AI help, no Views, no editor code loaded. The first two are now asked at `contact`, not `company`. The form's formula section depends on the feature, not on the type, so nothing is lost.

## Run by me

| Command | Result |
| --- | --- |
| `automations-registered`, `neutral-words`, `frozen` of `tools/checks` | ok: 12 files that ask a model and 35 schedules; 3,568 files; 54 frozen files |
| `pnpm test` of `assistant/rules`, `billing-stage/matrix` | 2 files, 47 passed |
| `pnpm test` of `db/tenant-tables`, `api-contract/contract`, `server/jobs/{accounts,registry}`, `assistant/run` | 5 files, 103 passed |

No browser suite and no whole suite was run.
