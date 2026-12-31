STATUS: DONE

TINB4S08j: `unconfirmed` of `inbox.leads.assessment.get` is null for a caller who is not told who wrote; the reasons of an assessment name the criterion and no value.

## What was built

- `hidesText(store, b)` of `packages/server/src/inbox/leads.ts` is the one question and needs no message: it asks the caller's store for a message with a new id whose text is empty. The store refuses it for a type the caller may not read and for a hidden text; it names nothing that exists. `messageItems` uses it as before.
- `leadAssessment` asks it first, on every lead. When it says "hidden" the marks are not read: null, and the same calls whether there is a mark, none, or no message. Else the list as before.
- Contract: `.nullable()` and two comment lines; no text, no import. No generated file names the procedure.
- Texts of `lead.assess.*`: `budgetBelowMinimum` (amount, minimum), `area.stateNotServed` and `area.stateServed` (state), `area.radius` (km) lost their values. The places that fill a text now are `outOfArea`, `notALead` and `declined`, each with another built-in text. Verdicts, scores, codes and actions are unchanged.
- `docs/ARCHITECTURE.md` (the mark, the proof beside a message, "No contact detail" with lists, exports, shared links and copies, the reasons), `docs/DECISIONS.md` (five lines).

## Done when

1. **Through the API, with roles of the tenant's own**, each on a lead with marked facts, one without and one without a message, all three with the same values: `packages/server/test/procedures/inbox-unconfirmed-rights.test.ts` (new).

   | The caller reads | `unconfirmed` on the three leads |
   | --- | --- |
   | everything | `[budget, name]`, `[]`, `[]` |
   | the lead and conversations, no message | null, null, null; the three answers are equal |
   | the lead alone | the same |
   | the messages without their text | the same |
   | only messages that are their own | `[budget, name]`, `[]`, `[]` |
   | the leads and the messages, no conversation (added by the review) | `[budget, name]`, `[]`, `[]` |
   | everything but the lead's budget | `[name]`, `[]`, `[]`; the word budget is nowhere |

   Messages under a condition: the store refuses the question to nobody who has a read right on the type, so the list is given, also of a lead with none of the caller's messages. That is right: the condition says which messages they read, not that a text is hidden from them, and a null there would tell of a message they may not read.
   What it costs: one call of the store's `list` on each of the three leads; for who is not told `get` and `list` and nothing after, with the same reads on all three.
2. **Red before the change** (the seven source files as they are at `d89c81cbe5`, the tests of this step):
   - who is not told, three cases: `AssertionError: expected { marked: [ 'budget', 'name' ], …(2) } to deeply equal { marked: null, unmarked: null, …(1) }`
   - the cost, two cases: `expected [] to have a length of 1 but got +0`; `expected { …(3) } to match object { calls: [ 'get', 'list' ], …(1) }` (it called `get, get, history` and told). In their first form both cases failed on old and new code alike, because the proxy stood over a frozen store; that run proved nothing and was repeated.
   - isolation: `expected { …(5) } to match object { unconfirmed: null }`
   - Green from the start, because they say what must not change: all rights, a condition, a hidden fact field, the shared list on the screen (three cases).
3. **5, the case over all texts**, `rules.test.ts`, "has no text with a value of a fact or of the settings, whatever the verdict", red before: `AssertionError: expected 'The job is in {state}, outside the st…' not to match /[{}\d]/`. It builds the closed list of what may be written (a text of `lead.assess.*`, alone or filled with another one), runs every rule, compares, and fails when a text of the list was never written. The two older cases with the old words were red with it.
4. **Isolation**, `isolation/inbox.test.ts`, "TINB4S08j: …": one and the same answer, null, with no mark, with a mark of B on A's lead and with a mark of A; B's lead is 404 without the word.
5. **A shared list of leads**, `share/shared-get.test.ts`, "a shared list of leads (TINB4S08j)", four cases. The hidden columns are gone and counted (2). The list filtered by a hidden field is gone and counted (1), as is the list for who may not read leads; for both the whole answer is compared, and it holds no name of a hidden field, no value, no record and no word of the sender. Another workspace: the `NOT_FOUND` of an unknown id. The copy on paper for the member with the hidden fields was red before the change: `AssertionError: 1,739.46: expected true to be false` (the budget, out of the reasons).
   `screen` is null once no part is left. A heading without a text is a part and stays, empty, so a screen of such a heading and a list that goes is answered as an empty heading with `removed: 1`; with a typed heading, which goes for a colleague, it is null. That is main's rule (`docs/contracts/permissions.md` 5.8; `sharedGet` in `packages/api-contract/src/contract/screens-shared.ts`), and both forms are asserted.
6. **Checks of `autobuild/plan.json`**, one after the other, and `pnpm kpi:k2 --gate`:

   - The new file: `1 of 1 new test files, 8 passed, 0 failed, 0 skipped`; `success true, 1 of 1 files, 1.4 s (at most 20)`. The review added a case: 9 now.
   - The existing suites of the step: `Test Files 139 passed (139)`, `Tests 2646 passed (2646)`, exit 0.
   - `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (4698 cases, 0 failed; tenant tables covered 160 of 160; tenant procedures covered 363 of 363; tenant jobs covered 81 of 81)`.
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok` in 53.2, 19.2 and 101.5 s.
   - `pnpm kpi:k2 --gate`: exit 0, `K2: 100% (24546 of 24546 matrix cases pass, 0 fail`.
   - The full verify is GitHub's run on the draft pull request; its line is the session's to add.

The change of `unconfirmed-facts.test.ts`, its setup only:

```diff
+const MESSAGE = objectOf('record_type', 'inbox_message').id;
...
+        [MESSAGE]: { read: { allow: true } },
```

Deviations:
- `packages/server/test/procedures/inbox-leads.test.ts` is not named by the brief and had to change: its role `x_inbox_leads_test` has a rule on the lead alone, and a case expects `unconfirmed: []` of its member. It got the same read right on messages; no expectation changed.
- `packages/server/src/inbox/leads/contract.ts`: one comment.
- A role that reads messages and no conversation gets the list, because it reads the text of the messages ("every other caller"); the review added its case.

Incident: while the full verify of TINB4S08g ran on the same databases, a vitest run of this step on two files without a database started the global setup of vitest, which migrated the shared test databases to this tree and closed old test tenants. That verify was stopped and discarded and `erp_test` was built anew; every result above is from after that.

SHARED WITH TEVL2: `unconfirmed` of `inbox.leads.assessment.get` can be null ("not told"); `assessLead` has new texts for four findings (above), nothing else; `extractLeadFacts`, the lead settings, `decideTurn` and `ReplyContext` are unchanged.

UI_DEFERRED: the assessment panel needs a word for `unconfirmed: null` ("not told"), which is not "everything is confirmed".

Searched and used: nothing generic in this step (rule 14).

Old texts (named by the review, now in `docs/DECISIONS.md` too): a lead that is won, lost or merged is not assessed any more, and reasons a member edited are theirs; both keep the text they have, and every lead keeps it in its history.

Skipped: none.

Verify: exit 0 in 4867 s. The one whole run of 30 December 2026 on commit 069ba9b5d9 (163,378 passed, 0 failed, 89 skipped), which holds this step's code, its review's repairs and main c504fa1d67, shared by TINB4S08g, TINB4S08j and TINB4S09 (order 1031: small steps of one package).
