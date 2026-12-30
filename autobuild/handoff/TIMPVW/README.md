# TIMPVW: where the track rests (30 December 2026, 18:40 UTC)

Done: S01, S02, S03 built, reviewed, closed. S05 built (dbef78ca3e), its gate passed, **not reviewed**. Main 44b7b2e62c is merged and the plan's corrections are in.
Whole run: S01 alone (de801fec1, exit 0). S02, S03, S05 and the merge of main have none yet; the run of group B comes after S05c.

Next:

1. `node autobuild/ab.mjs resume`, `next`: S05's review was issued and never started. Start it as printed, with the note below added to its prompt. Then the gate.
2. S05c (four profiles, sonnet/high), its review.
3. `timpvw-gate.mjs whole B` as a background command of the session's own tool: a detached one died when the machine was restarted. Then `green B`, then S04.
4. Before S04: S03's report says that a `Retry-After` on the account question or on a page of fields does not reach the collector (`sources/run.ts` hands on a code only). S04's brief takes it as given for all calls; settle it there.
5. A newer main only between two steps: `ab.mjs pause` before the gate that closes a step, then merge, then `resume`.

## Note for the reviewer of S05

The lists call a column "none" where the record types of the template have no field. The profiles for uploaded files (`templates/crm/intake/profiles`, `templates/crm/intake/README.md`,
`tools/seed/crm-new-fields.ts`) give many of the same columns of the same vendors a **new field**: `company_name` for the company of an address book, `department`, `address`, and more.
A customer who connects an account must not get less than one who uploads that vendor's file. So:

- hold every "none" against the file profile of the same vendor; where that one makes a new field, the list names the same one, and `compare` counts it as the place; what the file profile leaves out on purpose stays "none";
- the company of a Google, Microsoft or Jobber contact is then `company_name`, a text, and no link that a plan cannot fill;
- Pipedrive's `lead_id` of activities and notes: look how the file profile treats it, and say in the review what a plan can fill;
- the bound of 95 % stays, and the three numbers are counted anew. The profiles themselves stay S05c's.

This folder goes when S05 is closed.
