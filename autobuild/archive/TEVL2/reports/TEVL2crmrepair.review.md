VERDICT: PASS

Independent review of the CRM import repair (`TEVL2crmrepair.md`), on 898e111fc plus the uncommitted changes. PASS holds with the repair below, which is in the working tree.

## Found and repaired

1. **Should fix: the vendor's status word was lost after the import.** The builder kept a word without an equal ("Working - Contacted", "Attempted to Contact") only in the issue. `applyPlan` does put the word in the issue, but the load as designed stores issues as `{ field, column, code }`, without a value (`docs/design/part-40-core.md`, `issues`), and its download holds skipped rows only. A lead that was contacted would have become `new` with its word gone: 16 of 39 HubSpot, 11 of 43 Salesforce and 20 of 41 Zoho leads of the fixtures that have a status.
   The profile format has an honest alternative that the profiles already use for tasks (`done` beside the word). The same column now also fills a new field `old_status`, "Status in the old system", with every word. The issue `unknown_option` stays, because the app's own status could not be set.
   Changed: the three profiles, `tools/seed/crm-new-fields.ts`, the fixture makers and three `expected/` files, `templates/crm/intake/README.md`, the line in `docs/DECISIONS.md` (it had rejected this field), and `tools/seed/crm-profiles.test.ts`. That test, new in this repair, forbade any second field with "status" in its key; it now allows exactly `old_status`, and only as a plain copy of the word.
   The builder's report still says the word is kept in the issue only; this replaces it.

## Judged

1. **Mappings: right.** `Closed - Converted` is `qualified`: `won` and `lost` are the lead map's `closedValues`, which shut a lead to assessments and automatic merges, and a won lead is planned to count as a customer in advertising results. A converted lead is a contact and perhaps an open deal. The price: an assessment may still change such a lead's status.
2. **Unknown words:** see the repair.
3. **Expectations: not loosened in effect.** `unknown_option` passes only for a choice field with options of its own and a word that is not exactly one of their labels. That check alone would accept a forgotten vendor mapping; the `lead status` tests catch it. Four planted faults, each red, then taken back:
   - "Junk Lead" missing from the Zoho profile;
   - the same missing from profile, maker and expected file together;
   - "Closed - Converted" as `won`;
   - HubSpot with `other: "empty"`, which would drop words silently.
   The first three were caught by the `lead status` test alone: the fixture scoring did not turn red.
4. **Fixture rows:** 123 changed, not 113 (39 HubSpot, 43 Salesforce, 41 Zoho; the builder's own table adds up to 123). Compared by script: only `status` and its issue differ, each as its mapping says, and now `old_status`, always equal to the word expected before.
5. **Required with a default: right.** `lead.status` is the only required field of the template with a default. `deal.stage` and all other required fields have none and stay required.

## Open

- **A lead address of several lines (matters before the load is built).** `lead.address` is `text`, and the store refuses line breaks there (`invalid_format`), so such a lead may be refused as a whole. Salesforce streets often have several lines. The field the import made before was `longText`, so this is new with TINB4's field. No profile can solve it; the load (`prepareRow`) or the text transform of `@erp/intake` must join the lines. No server code runs a profile yet.
- A converted lead whose status is a word of the customer's own arrives as `new`. `converted` and `old_status` still tell it. The format's override cannot be used, because it makes new options of unknown words.

## Commands, on the final code

| Command | Result |
| --- | --- |
| `pnpm test tools/seed packages/intake tools/kpi/test/crm-exports.test.ts` | exit 0, 71 files, 3,888 tests |
| `pnpm lint` | exit 0 |
| `pnpm check` | exit 0 |

No other vitest or verify was running before each run. Not run: `pnpm verify` and the browser suites.
