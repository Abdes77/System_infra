# Review of TADPS02d

No changes needed.

No frozen contract file was changed by the step.

## Checked

- **The 18 new days and DW-10, worked out from the input alone**, by hand, before I looked at `why`, findings or decisions: all agree (state, ratio, T, counted campaigns, order of pauses and starts, amounts, basis, alarm).
- **A second time by script**: my own evaluator outside the repository, over the budget days of TADPS09 with DH-10, DH-11 and DW-10. 53 agree, all new ones among them. Two older ones differ because the evaluator leaves out a rule TADPS02b settled (DB-17: never below the smallest budget; DB-30: at most 20 changes). Six older ones were not evaluated (DB-20, DB-21, DB-31, DB-32, DB-41, DB-42: a start that waits, an unknown budget, a rule that is off).
  - Limit: of DH-10 and DH-11 the script covers the budget decisions only. Their `_day` row, weekly note and the findings of the other rules were checked by eye.
- **Present days**: only DW-09 and DW-10 have a campaign with `countsLeads` false. DW-09 is a Tuesday about waste only and rightly stays. DW-10 is corrected and named in `docs/DECISIONS.md`.
- **The eight kinds**: each has its case, and the cases tell the new rule from the old one (DB-44 and DB-50 give the campaign for visits the most leads; in DB-49 and DB-53 the old order would pause the other campaign).
- **The tests**: the finding of `move_budget` is now expected by the decision instead of always. That follows the brief and is not a loosening; the count and both orders are worked out anew from the input. I read them and did not repeat the builder's six spoilt cases.
- Scope, secrets, licences: test data, one test file, documents and the step's own report files; no new package, nothing copied.

## The readings the builder asked to look at

1. **DB-58 (line 6 lowers the raise of a campaign for visits)**: agreed. The brief ties "no money moves between the two kinds" to step 4, and its point 4 says the 5 % rule does not change. The campaign for visits only gets a smaller raise, never a cut.
2. **DB-48 (`campaigns` 0 beside a locked campaign for leads)**: agreed; it changes no budget.
3. **DB-45 (basis `move_budget` for the campaign for visits)**: agreed, Q41.1316, 7 goes by the day.
4. **A tie in starting: open, for the plan.** The brief says "then id. Starting again runs in the reverse order", which read literally starts the larger id first. The builder kept TADPS02b's line (the smaller id first), wrote it down, and the new order test holds it. No case has such a tie, so TADPS09, whose brief has the same sentence, could build either and pass. I added no case, because it would settle a question the brief leaves open. TADPS09 should follow the line in `docs/DECISIONS.md`, or the chain session should say otherwise before it starts. It only decides which of two equally strong campaigns starts first.

## Commands

- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/days-cases.test.ts`: ok, 27 tests passed.
- `scope`, `free`: ok; `frozen`: 595 cases compared, ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok.
- The full `pnpm verify` was not run (contract section 1); `TADPS02d.verify.json` records the builder's run with exit 0 in 1,285 s.
