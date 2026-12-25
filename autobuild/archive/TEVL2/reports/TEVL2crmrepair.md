STATUS: DONE

# Repair: CRM import profiles and TINB4's own `lead.status` and `lead.address`

## What changed

- `templates/crm/intake/profiles/{hubspot,salesforce,zoho-crm}.json`: `status` (all three) and `address` (Salesforce, Zoho) go to the template's fields, no longer to new ones.
- `tools/seed/crm-new-fields.ts`: `status` and `address` are gone from `lead`, so no profile may make them.
- `tools/seed/template-intake.ts`: a required field with a default is not `required` for an import. `deal.stage` has no default and stays required.
- `templates/crm/intake/fixtures/make/{frame,hubspot,salesforce,zoho-crm}.ts`: the makers expect the options and the issues below. The export files are byte for byte the same; three files of `expected/` were written again by `write.ts`.
- `templates/crm/intake/README.md`: the rules of each system. `docs/DECISIONS.md`: two lines at the end.

No change under `packages/`, to `lead.json`, or to migrations.

## Status mapping

In all three profiles the words of the template map to themselves: New `new`, Qualified `qualified`, Not a fit `not_a_fit`, Won `won`, Lost `lost`. `Merged` is not mapped: without `merged_into` it would be a merge of nothing.

| Vendor | Word | Option |
| --- | --- | --- |
| HubSpot (`Lead Pipeline Stage`) | Disqualified | `not_a_fit` |
| | Attempting, Connected | none: reported |
| Salesforce (`Status`) | Open - Not Contacted | `new` |
| | Closed - Converted | `qualified` |
| | Closed - Not Converted | `lost` |
| | Unqualified | `not_a_fit` |
| | Working - Contacted | none: reported |
| Zoho (`Lead Status`) | Not Contacted | `new` |
| | Junk Lead, Not Qualified | `not_a_fit` |
| | Lost Lead | `lost` |
| | Attempted to Contact, Contacted, Contact in Future, Pre-Qualified | none: reported |

- **Words without an equal.** The existing profiles always make a new option of them (`other: "new"`, 69 places), which is not allowed in this field. They use the format's `other: "error"`: no value, and the issue `unknown_option` with field, column and word. The store then gives the lead `new`. The vendor's word is kept in that issue only, not on the record: a field for it would be a second status.
- **A judgement to check:** `Closed - Converted` is `qualified`, not `won`. The lead became a contact and perhaps an open sale; `converted`, `converted_at` and the three links are still filled.

## Address

`lead.address` is `text`: the store takes one line of at most 500 signs. The profiles say `maxLength: 500`; a longer one is reported as `too_long`.

**Open, not solvable in a profile:** a `Street` of several lines (Salesforce allows them) keeps its line breaks, and the store refuses those in a `text` field (`packages/records/src/model/values.ts`). No transform of the format joins lines, and `packages/intake/src` was not to change. The same holds for every `text` field an import fills. No server or app code runs a profile yet, so nobody is affected today; whoever builds the load must join the lines, or the format needs a transform for it. The README says so. No fixture has such a street.

## Changed expectations

Only `status` of lead rows, because it expected a new option of a new field. A comparison of old and new rows shows no other difference; no address value changed.

| File | Rows | Old (new option) | New |
| --- | --- | --- | --- |
| `hubspot-sv.jsonl` leads | 9 | New | `new` |
| | 5 | Qualified | `qualified` |
| | 9 | Disqualified | `not_a_fit` |
| | 6 | Attempting | issue `unknown_option` |
| | 10 | Connected | issue `unknown_option` |
| `salesforce.jsonl` Lead | 12 | Open - Not Contacted | `new` |
| | 9 | Closed - Converted | `qualified` |
| | 11 | Closed - Not Converted | `lost` |
| | 11 | Working - Contacted | issue `unknown_option` |
| `zoho-crm.jsonl` Leads_001 | 11 | Not Contacted | `new` |
| | 10 | Junk Lead | `not_a_fit` |
| | 11 | Attempted to Contact | issue `unknown_option` |
| | 9 | Contact in Future | issue `unknown_option` |

One check of `tools/seed/crm-exports.test.ts` had to learn a code: its list of issues a choice may have was only `too_long`; `unknown_option` is now allowed too. So that this loosens nothing, it is a fault for a field the import makes itself and for a word that is an option of the template; two new damaged copies prove both.

## New cases

- `template-intake.test.ts`: "a required field with a default is not asked of an import" (`lead.status` not required, `deal.stage` and `lead.name` required).
- `crm-profiles.test.ts`: "lead status: hubspot / salesforce / zoho-crm" (HubSpot "New" gives option id `new`), "lead address: salesforce / zoho-crm" (fills `address`; too long is reported), "lead: the status and the address are those of the template, in every profile", "lead: no export gives a second status or address, or one more status".
- `crm-exports.test.ts`: the two damaged copies above.

No test was removed, skipped or weakened.

## Commands

| Command | Result |
| --- | --- |
| `pnpm test tools/seed/crm-profiles.test.ts tools/seed/crm-exports.test.ts` before the change | 18 failed, 215 passed |
| `pnpm test tools/seed packages/intake` | 70 files, 3,874 tests, all passed |
| `pnpm test tools/kpi/test/crm-exports.test.ts` | 14 passed |
| `pnpm lint` | exit 0 |
| `pnpm check` | exit 0 (with `no-crm-code` and `licences`) |
| `pnpm exec tsx tools/kpi/crm-exports.ts --print` (writes nothing) | every system met, 926 of 926 columns |

The exit code of the test runs was not printed (they went through a filter); the figures are vitest's own summary.

**Shared database.** No test file of `tools/seed` or `packages/intake` uses the database (`crm-exports-run.test.ts` does not either). But the global setup of vitest does, in every run: it migrates and deletes stale test tenants. It ran in my three `pnpm test` runs, without waiting for the other builder. In the run whose setup lines I saw it applied 0 migrations and deleted 0 tenants; no other vitest was seen when I looked before the first edit and after the main run.

Not run: `pnpm verify` and any browser suite.

Deviations: none beside the issue code above.
Skipped: none.
Code search (rule 14): none; only template data and small glue.
