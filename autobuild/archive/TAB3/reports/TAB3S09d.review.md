# TAB3S09d review: the comparison of confirmed amounts at a start, and the type of a fact

Model: fable
Verify: exit 0 in 2992 s
Own fault: in gates.ts I let the comparison pass whenever the confirmation named no codes (`isSeen || sent.codes.length === 0`). None of the builder's 22 cases of `the amounts that staff sent as confirmed` saw it; my new case `shown again with no code missing, and changed once more` did (1 of 27 failed). A second one in limits.ts (one text taken for a list limit under `is`): seen by the builder's property `takes a fact for a staff limit only when it is of the type of the limit and fits the op`, not by KTB 6, whose limits hold no such pair. Both are taken back; gates.ts and limits.ts are equal to the commit of the step.

I did not see the work. The product code of the step is right and I changed none of it. What I changed is one test file: five cases for ways that no case held.

Frozen contract files changed by the step: none. Protected paths changed by me: none. Nothing was copied from elsewhere, so THIRD_PARTY.md needs no row.

## Problems found

1. **Medium, tests only, repaired.** No case sent a confirmation with **no codes** and amounts that are no more, with a complete list. That is the confirmation staff send after the new `changed_since` (its `detail` has `codes: []`), so it is the second round of every start this step refuses. The code compares it; a fault there passed all 73 cases (see `Own fault:`). Added: `shown again with no code missing, and changed once more: the second look is compared too`. It also holds that a value taken away after that look asks for its code (`limits_missing`), because nobody confirmed one.
2. **Low, tests only, repaired.** Four more ways the brief names for the reviewer had no case; each passes on the code as it is, and four of the five new cases fail with the repair taken out:
   - `of a draft that was replaced, with a list that is complete: they do not start its new rev`: the old `rev` is refused before the gate and `withConfirmation` says `{ codes: [], rev: 2, amounts }` (until now only held with codes missing); the new `rev`, guessed, with the amounts of the old draft is `changed_since`.
   - `of a third version alone are other ones`: three versions, only `c` changed.
   - `two confirmations at once, one of amounts that are no more: that one never starts`: 10 rounds, both orders; the one of now always starts, the other ends `changed_since` or `wrong_state`, one start is written (`rev` 2).
   - `cannot be read for a draft of another rev: an error, never a refusal that shows a part of them`: since this step `withConfirmation` throws too when a kind does not say the amounts of a version; before, it answered `changed_since` with that version left out.

## What I tried, and what stopped it

`startGate` has two callers, `startPlatformTest` and `startTenantTest`; `startMove` has the same two, so nothing starts beside the gate. The staff procedure of today sends `{ codes: [], rev }` and no amounts.

| Way to an amount nobody saw | Result | Held by |
| --- | --- | --- |
| complete list, amounts changed behind the same ref and `rev` | `changed_since`, codes none | builder, case a |
| two drafts of one `rev` | `changed_since` | builder, case b; `TAB3 attack 2` while codes are missing |
| list saved, saved in part, emptied, extended by a currency between showing and confirming | `limits_missing` with the codes of now, or the limit's code when a version breaks the new value | existing cases and the builder's |
| amounts in another order of keys | starts (the same amounts) | builder |
| versions swapped, another currency, another highest amount, a version less, one more, texts for numbers, `{}`, `null` | `changed_since` | builder (8) |
| a second confirmation with no codes | `changed_since` | mine |
| a replaced draft, complete list, the new `rev` guessed | `changed_since` | mine |
| a third version alone | `changed_since` | mine |
| amounts that cannot be read (throws, nothing, no whole number, one left out, no currency) | plain error, nothing written | builder (5), mine for another `rev` |
| two calls at once | one start at most, never the one of old amounts | mine; the builder's race for a save and a change at once |
| the AI, a kind, the watch send a confirmation | not looked at: `limits_missing` while a code is missing | builder |
| a tenant's test | `defineTestKind` refuses a tenant's kind that confirms; the home builds `{ codes: [], rev }` itself | builder |

- **With the repair taken out by hand** (`if (codes.length === 0) return passed;`): 20 of the 78 cases fail, the builder's a, b and the race among them. The file was put back.
- **Does anything start that was refused before and should be?** No. With codes missing the condition is the one of before (exact codes, and no other amounts when sent). With none missing the step only adds refusals.
- **Is a refusal a way to write something?** Not to the test, its events or the audit: every refusal of these cases goes through `changesNothing` or compares `side.written`. One thing is written by a refused start as by a passed one, as before this step: the gate's lock makes the row of the kind in `platform.experiment_kinds` when it is missing (`lockRows`), with no value and no mode, which reads as no row.
- **The race of the builder** is honest: a started test is one whose kind said 700 while the start ran (the amount staff sent), a refusal always shows 650 and wrote nothing, and both outcomes occur.
- **The deviation** (other amounts while a code is missing stay `limits_missing`, not `changed_since`): right. Three existing cases (`TAB3 attack 2`) hold that code, nothing starts either way and `detail` is the same.

## limits.ts

I ran `checkFacts` on 249,984 combinations against a table of my own: three types of limit, seven `op`, both kinds, with and without `per: 'currency'`, 31 facts (missing, `null`, `-0`, `1.5`, `NaN`, a number above the safe range, both switches, texts as `'no'`, `'1'`, `'true'`, lists, a list with a number, a nested list, a list with holes, an object, an array-like, boxed values, a symbol, a bigint, a function), the fact there and left out, four states of the value (none, right, of another type, `null`), `'skip'`, the key waived, more keys waived, none waived, five currencies. 0 differences: a fact that is not of the type of its limit is `fact_missing` with the limit's code in every one, and nothing passes without a value but with `'skip'` or its own key waived.

- Limits fixed in code: I listed every pair of `op`, fixed value and fact that passes (14 values, 19 facts). Only facts that hold pass; a fact of another type than the fixed value is refused with the limit's own kind. Nothing to change.
- The changed existing case (`names exactly the keys for which a challenger is refused as limit_missing`) had to change: it gave the number 1 to limits of every type. It still compares `missingCodes` with the refusal for every generated limit, so it holds what it held.
- The 10 named cases and the history are additions only (cases/limits.json +350 −0, histories.json +18 −0).
- **The judge knows the rule by itself**: `ABOUT` is a table by the type of the limit, written beside `TAKES` by `op`; limits.ts has `isOfType` and one exception. They differ in one pair that no kind of the judge has: a list limit under `is`, where the judge takes a text and the rule takes nothing. The rule is the stricter one there, the property holds it, and KTB 6 cannot reach it.
- The planted fault `fact-of-another-type` is found by rule 1 (history 135), and by its named history.

## Open, for others

Described by area and owner only (the repository is public); the detail went to the track session before, in autobuild/reports/TAB3S07.review.md and in the builder's report.

- Low, money, the start: `Confirm.amounts` is optional in the gate, so the comparison holds for callers that send them. No request can reach it today (the procedure sends no codes). Owner: TAB3S10a, whose brief makes `amounts` required in the contract of `experiments.start`.
- Low, money, kinds: the gate compares the amounts at the moment it reads them. A kind that reads amounts from outside the draft has to read them under the locks of the start. Owner: the track that writes the first such kind (TAB4 or the track of prices), with a case of its own.
- Note for TAB4 (kinds.ts): a pair of type and `op` that takes no fact (a number under `in`, a switch under `below`, a list under `is`) is let through by `defineTestKind` and then refuses every act; refusing it at registration says it earlier.

## Checks run

- `pnpm test packages/server-admin/test/experiments/start-gate.test.ts`: 78 passed (73 of the step, 5 of the review).
- `pnpm test packages/experiment-rules packages/experiments tools/kpi/test/experiment-rules.test.ts`: 27 files, 774 passed.
- `node tools/kpi/experiment-rules.mjs --only KTB6 --gate`: exit 0, 0 of 100,000 broken. `--plant all --gate`: exit 0, 27 of 27 found. The KTB 6 run added its row to docs/KPI_LOG.md and its reading to autobuild/kpi.json; a row from the run with my planted fault was taken out again.
- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments`: 58 files, 1,799 passed.
- `node autobuild/steps/tab3-checks.mjs told platform list,start,arm,touch,apply,watch packages/server-admin/test/experiments/platform-guard.test.ts`: 46 stories passed.
- `untouched packages/server/src/experiments/kinds.ts` and `tab2-files TAB3S09d`: pass.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- `bash autobuild/steps/tab3-verify.sh start TAB3S09d.review`, then `wait`: `VERIFY-END exit 0 in 2992 s`, 2,464 test files, 99,185 tests; the tree before and after the run is the same, and nothing outside `docs/` and `autobuild/` changed after it.

## Files changed by the review

- packages/server-admin/test/experiments/start-gate.test.ts (five cases added, none changed)
- docs/KPI_LOG.md, autobuild/kpi.json (written by the KTB 6 run)
