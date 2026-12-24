# Third correction of the T15I plan: T15IS16a group B and the notes of 24 December

Second version: with the points of autobuild/reports/T15IS16a.review.md and the five decisions of the orchestrator.

Order on the branch head eb223c823: plan-corrections-merge1.patch, -screens.patch, -16a.patch. Then `ab.mjs replan`. No step added, none made bigger; built steps untouched. Read for this: T15D cccd4231d, T15K 8d5fe3181, main 9139aec1b, and the side patches of T15IS04 and T15IS05b.

## Group B, each point checked
| Point | Verdict | Where |
| --- | --- | --- |
| 1 one ref for 2b | right; T15D holds main 7e4746361 | NEEDS, plan.json merge_points |
| 2 hardening.test.ts refuses `PERIOD_AREAS` | right: the test reads every file of src/finance; periods.ts line 25 is a list at load. T15D plans the change in T15DS11 (reason in its state.json), after T15DS09 | NEEDS and plan.json: merge 2b waits for both |
| 3 migration 1515 | right, but no separate step: `beside packages/db` after the merge already runs the tests of T15IS02b. Added there: records, permissions, server/test/finance | NEEDS |
| 4 exemption text | right, with three changes, below | T15IS04, 06, 08, 09 |
| 5 exchange rate | right; recomputed: `17012.123456789012` gives `...013`, `0.000000512345` gives itself through `toDecimalString`. A rate of at most 12 decimals keeps at most 12, so the function never answers null here. At the top the result can be no rate (`999999999999.999999999999`): `isRate` again, `invalid_rate` | T15IS06, 09 |
| 6 product's type | right, in full now: no reference or no target gives null; missing is empty, not hidden; by key and field type; customer and `credits` too | T15IS04, 06, 09 |
| 7 text of `vat_check_unavailable` | right, with the cause that no source is set up (T15K vat.ts line 236) | T15IS13, and the runbook line of T15IS20 |
| 8 five record codes | right (T15DS11 line 65). The brief listed `number_taken` as ours: removed. Its test compares every code with a text, so it must leave the five out by name | T15IS13 |
| 9 import's dry run | right, but gone at merge 3, since T15DS11 is then in main; one sentence | T15IS16 |
| 10 states | taken over, at 00:45 UTC | NEEDS |

**Point 4, as decided.** `documentLanguage` and `exemptionTextOf` are in `compute.ts`, built by T15IS04 with the types of `InvoiceRow` and `ComputedRow` and their test; T15IS06, 08 and 09 use them. `documents.calculate` answers one text in every case.

**The side build of T15IS04 (t15i-side-T15IS04.patch of 00:35) does not have this yet.** To change there: the output schema and `calculate.ts` still answer map or text; `context.ts` answers null as a whole when `product` or `customer` has no target (now: null for that one only) and does not check that the field is a reference; `readBeside` in `load.ts` finds a field by key without checking its type; `compute.ts` keeps the old copy of the text.
Also: `rate` and `tax_rate` come back as numbers, and rows are matched by text, so they pass `toDecimalString(n, 4)` first.

## The notes
(a) T15IS01b: admin's read rule in roles.json, "no rule" removed; T15IS14 says it replaces it. Order of the side patches: T15IS01b, -number (merge 2b holds T15DS09), -admin-read; before T15IS14 take -admin-read back with `git apply -R`.
(b) A question for the reviewer of T15IS14, with the default "accepted".
(c) Merge 3 in NEEDS: awaited promises, K1's own configuration, `kpi:k1:selftest --whole` once for part-15-invoicing.test.ts, `.dependency-cruiser.cjs`, all of packages/server/test.
(d) T15IS06: private person with name, address, e-mail and **country**: without `buyer_country` the computation answers `required`.

## Uncertain
- T15DS07 to T15DS09 are not reviewed; T15DS08 is a brief. `repeat.sh` was rehearsed on T15DS06 and may stop at a file those steps touch.
- If T15D leaves the change of `PERIOD_AREAS` in T15DS11, merge 2b and all that needs it wait for T15DS11; its session must be told.
- Whether an exemption text in English alone is enough for buyers abroad was not checked against the law.
- Whether part-15-invoicing.test.ts needs an entry in the self-test's lists is known only after merge 3.
- side-PLAN.lines and side-SCREENS.lines still name the older source of merge 2b; the first line of side-PLAN16A.lines replaces that, so append it after them.

Checks: the three patches apply in order to the head and give exactly this tree; `ab.mjs validate`: valid, 26 steps, 0 errors, the one old warning. No tests run.
