# TINB4S08j: independent review

**Verdict: the step holds. No fault in product code; none changed.** One missing test and one incomplete line of `docs/DECISIONS.md` repaired. Reviewed: `git diff d89c81cbe5 316d67bfdc -- . ':!autobuild'`. The findings were written down before the builder's report was opened. No frozen contract file changed in the step or here.

## Findings

| # | Weight | What | Done |
| --- | --- | --- | --- |
| 1 | low, test | `docs/DECISIONS.md` says that a role which reads messages and no conversation gets the list, because it reads their text. No test said so. | A role and a case in `inbox-unconfirmed-rights.test.ts`: the list on the three leads, and `records.list` gives that member the text of every message. The code was right, so the case was green at once; it is red when the question also asks for conversations (mutation 10). |
| 2 | low, document | "A lead assessed before keeps its old text until its next assessment" is not whole: a lead that is won, lost or merged is not assessed any more, reasons a member edited are theirs, and the history of a lead keeps the old text. | Said in the step's line of `docs/DECISIONS.md` and in the builder's report. No code: rewriting old leads is not in the brief. |

## What was asked, and the answer

- **Fewer and fewer rights.** For who may read no message, or not their text, the answer is null and the same on a lead with a marked fact, one without and one without a message. The store refuses before it looks at a row; the marks are not read then, so calls and reads are the same too. A hidden fact field is never named. An unreadable lead is `NOT_FOUND` before the question.
- **Messages but no conversations: the list is right.** That member reads the text of the messages through the record store, and the brief's null is for who may not read them or their text.
- **Messages under a condition.** The list is what the brief asks to be explained, and the reason given holds: a null for a lead with none of their messages would tell that there is one.
- **All rights: no warning is gone.** The question names a new id and a long text, so the store's guard on large types does not refuse it. Tried with a message type of 900,000 counted records (a probe, not kept): answered, while a filter on another field was refused. It costs one read.
- **`senderProven`** answers as before (`inbox-sender.test.ts`, untouched, and mutations 4 and 6).
- **Reasons without values.** Every caller of `inboxText('lead.assess.*')` was read: `assess.ts`, `criteria.ts`, `service-area.ts`, and the labels in `fields.ts` (the extraction prompt, which never held a value of these texts). Only `reasons` and `missing` reach the lead. `area` (with its postcode and state) and `disqualifyCode` go nowhere: not to the record, an answer, a notice or the audit. No notice and no reply prompt reads the reasons, so staff and the AI lose nothing they act on; staff see the amounts in the lead's own fields when they may. Scores, codes, verdicts and actions are unchanged in the diff and in the tables of `leads.test.ts` and `decision-maker.test.ts`.
- **Changed tests.** `unconfirmed-facts` and `inbox-leads`: one read right on messages in the set-up, no expectation changed; the second file is not in the brief's list, is needed, and is recorded. `rules`, `leads`, `decision-maker`: words only. Nothing is weaker.
- **`shared-get.test.ts`.** The expectation follows the rule: `screen` is null once no part is left; a heading without a text is a part and stays, empty (`trimScreen` with `dropText`; `sharedGet` in `screens-shared.ts`; permissions.md 5.8). The brief's `screen: null` is asserted in the form with a typed heading. The whole answer is compared; it holds the sender's id and name, the time and `removed`, and nothing of the hidden fields, their values, the record or the sender's words. The paper copy is red as soon as a value is back in the reasons (mutation 7).
- **Contract.** `.nullable()` and comments only, additive; no reader in the repository takes the field apart.

## Mutations, each put back

| # | Taken out or changed | Red |
| --- | --- | --- |
| 1 | the question in `leadAssessment` | 6, the isolation case among them |
| 2 | an empty list in place of null | 4 |
| 3 | `ForbiddenError` not taken for "hidden" | 3 |
| 4 | `ValidationError` not taken for "hidden" | 2, one in `inbox-sender` |
| 5 | marks read first, asked only when there is one | 5 |
| 6 | the question in `messageItems` | 1 |
| 7 | the amount back in the budget's reason | 3, the paper copy among them |
| 8 | a placeholder back in a catalog text | 2 |
| 9 | the state added to the area's reason | 2 |
| 10 | the question also asks for conversations | 2, the new case among them |

## Commands

- `pnpm test` of the nine new and changed or neighbouring files, before any change: exit 0, 303 passed.
- `pnpm test` of `inbox-unconfirmed-rights`, `inbox/leads`, `inbox-leads`, `inbox-sender`, `share/shared-get`, `isolation/inbox`, after the changes: exit 0, 24 files, 600 passed.
- `node tools/verify.mjs --only typecheck`: exit 0; `--only lint`: exit 0; `--only check`: exit 0 (again after the last document change).
- Not run, as told, because no product code changed: `pnpm kpi:k1 --gate` and the plan's long list. No full verify; GitHub's run is owed as before.

## Open, not of this step

1. Information disclosure inside one workspace, low, older than the step: other answers of the inbox about leads (the lead list, the suggestions and the merge) still let a member who may read leads and no messages conclude something about messages or their senders. The brief freezes every other answer; it wants a step or a decision of its own.
2. Access rules, low: a role whose message rule is allowed and yet admits no message at all (a condition or link that never holds) gets the list, as every role with a condition does. The store refuses nothing there, and the brief forbids a second rule over roles.
3. For the screen and the assistant: null must read "not told", never "everything is confirmed". The builder names the panel under `UI_DEFERRED:`; the assistant's row for this procedure does not explain the field either.
