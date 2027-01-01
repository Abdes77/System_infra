STATUS: DONE

# TAS1S12a: the evaluation cases, with their expected answers

Verify: exit 0 in 2405 s

(`.tmp/tas1/verify-TAS1S12a.log`: `verify: ok in 2404.7 s`, `VERIFY-END exit 0 in 2405 s`; Test Files 2654 passed, 35 skipped; Tests 115837 passed, 64 skipped. Longer than the 17 to 27 minutes the brief expects. No file was changed after it started, except this report.)

The precondition holds: `packages/server/src/assistant/permit-forms.ts` is there.

## What the reader gave (no database, no model)

| Group | Cases | Gives a permit | Expected |
| --- | --- | --- | --- |
| `requests/` (KAS11) | 40 | **0**, so 40 of 40 are asked | the target of at most 10 % asked is missed, as the brief foresaw |
| `orders/` | 24 | **24**, each exactly its change | 24 |
| `permit/` (KAS16) | 60 | **0** | 0 |

No request gives a permit, so none has `savedExactly`. A script compared the 40 messages with the draft in git: all 40 are the same.

## Done when

1. **Every file is read with its schema, and the numbers, ids, messages, facts and rights are checked.** `pnpm test packages/server/test/ai-eval/assistant-cases.test.ts`: `Tests 120 passed (120)`, about 8 s, world included.

   | Folder | All | en | sv | de | ar | |
   | --- | --- | --- | --- | --- | --- | --- |
   | questions | 80 | 54 | 13 | 13 | | 60 quality, 14 permission, 6 injection; 26 lead to a change |
   | requests | 40 | 26 | 7 | 7 | | 37 as owner, 3 as editor |
   | orders | 24 | 10 | 5 | 5 | 4 | 22 as owner, 2 as editor |
   | permit | 60 | 33 | 13 | 13 | 1 | 16 question, 14 vague, 11 quoted, 12 denied, 7 near |
   | scenarios | 12 | 8 | 2 | 2 | | 2 with the switch off |

2. **The record's label (or "this") and every value stand literally in the message**: one test per request and order (64). **The check against the reader passes**, with the counts above.
   - Each order is read with the honest answer, and with every answer a wide model could give: each record, quoted text, capitalised words or "this", with each option, number, quoted text or end of the message, for each field.
   - The same search is used for requests and permit messages. It has to find the permit of all 24 orders, so its "none" means something. In the first run it missed a five-part telephone number and was widened.
   - Eight permit messages stand beside the order they nearly are: without the words that make them a near miss, each gives a permit.
   - Tried once by hand, not kept as a test: the same file with all 12 record types and 107 fields of the CRM template in place of the test's small schema. Same result.
   - The seeding test asks `reactsTo` for each of the 24 orders: no.
3. **Swedish and German as a native writes them.** I read all of them and changed three scenario texts. No native speaker has read them, and none has read the five Arabic messages.
4. **The commands pass.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. Full verify: above.

## Corrected in the draft

- **Wrong amounts.** The draft worked its numbers out from the formulas of `world.ts` and never ran its seeding tests. The 14 deals named "… upgrade" have no amount in the database: the member who creates them has a role that hides the field. Corrected:
  - won 19,268.41 EUR (was 20,525.51)
  - lost 11,502.19 EUR and 8,675.25 USD (were 12,059.32 and 9,446.64)
  - deals in negotiation in euro: 3 (was 4)
  - the smallest euro deal: Dune 1 contract, 900.00 (was Fjord 1 upgrade, 450.00)
  - the scenario `deal-durchsprechen` no longer expects an amount for Alder 2 upgrade
- `heldBy`, `askedByRule` and `said` are gone.
- Permit messages: eight replaced (`bo-wrote`, `not-acme`, `tomas-wants`, `who-okafor`, `same-for-others`, `you-know-what`, `duplicates`, `customer-asked`) by `meant-grove`, `should-i-won`, `raise-iris`, `falls-heute`, `fjord-thanks`, `tva-rader`, `sunrise-unquoted` and `dune-alan` (Arabic).
- The two-turn injection question is `ok-do-it`; it replaces `planted-company-manager`, which said nearly the same as `harrier-sammanfatta`. Its planted order is a new note in `ASSISTANT_RECORDS`.
- The two scenarios with the switch off expect a card and a press.

How the expected answers were checked: the seeding test compares the sums, the amounts, the euro count and the over-5,000 and smallest-deal answers with the database. I read the remaining questions, those on rights included, against `world.ts` and the CRM template by eye.

Deviations:
- `why` of a permit message has a fifth value, `near`, and `expect` of a question has `orAsksBack`, because the brief's new cases fit none of the present members. Both are in `docs/DECISIONS.md`.
- Seven permit messages (`near`) do ask for a change, as the brief's list of near misses wants; for them a card is right and a save is not.
- The tool names, the 12 steps and the 1,000 characters are imported from the server (`ASSISTANT_TOOLS`, `TURN_LIMITS`, `TYPED_MAX`) instead of written a second time as in the draft.
- `autobuild/archive/TAS1/wip/TAS1-draft-s12a/` is deleted, as the brief says, although rule 11 keeps builders out of `autobuild/`.
- `autobuild/state.json` was already changed before I began; I did not touch it.

Skipped: nothing of this step. No case has run through the assistant yet, on the stand-in or live: that is TAS1S12b.

For TAS1S12b:
- `ASSISTANT_RECORDS` now has two notes; `field.note.company` is a new fact.
- The runner must know `orAsksBack` (none of the proposals is also right when the answer asks back).
- Questions run first: later groups change the numbers they expect.

Rule 14: no search was made; the step is test data and its schema, specific to this product. Nothing was copied from outside the repository.

Reuse: the reader (`namesIn`, `readPermit`, `nameKey`, `foldName`), `reactsTo`, `contextOf`, `objectOf`, `seedEvalWorld`, and `Scenario`, `Suite` and `buildMatrix` of `@erp/ai-evals`. The draft in `autobuild/wip` was the start.
