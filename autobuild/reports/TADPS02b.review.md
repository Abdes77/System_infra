# Review of TADPS02b

One problem found and corrected.

Changed after the full run: `packages/server/test/advertising/policies/cases/days-ads.json`, `packages/server/test/advertising/policies/days-cases.test.ts`

## Found and changed

1. **SHOULD. DA-07 contradicted the spec, DA-10, DA-11 and the step's own decision line.** The account has 1 lead on the last day and a median of 1. The case expected a finding of `notify_anomaly` on `leads` with `holds` false; Q41.1315 says "for `leads` a finding needs a difference of at least 3 from the median", and `docs/DECISIONS.md` says "no finding at all". TADPS07b must satisfy every case, so it would have been blocked or bent around it.
   - `days-ads.json`, DA-07: the part for `leads` is now `holds: null` (no finding), and `why` says so. Its decisions are unchanged.
   - `days-cases.test.ts`: a new test works out the median from the input and compares all cases that name `leads`. It fails on the old DA-07 and passes now.

No frozen contract file was changed.

## Checked

- **All 100 days worked out anew**, the 42 of Q41.1316 among them. I wrote my own evaluator of a day outside the repository, before I looked at the expected decisions or `why` of the budget cases beyond DB-01 and DB-02. The decisions of all 100 agree in order, amounts, basis and alarm; so do the findings, except DA-07 above. The named members of `_day` were compared by eye.
  - Limit of this check: I had read the 22 lines in `docs/DECISIONS.md` first, so it does not independently confirm which reading was taken. It uses `@erp/ads-signals`, `pace.ts`, `pace-sums.ts` and `format.ts` as they are.
- **The readings against the briefs of the next steps**: lines 14, 15 and 16 of the report and "never below the smallest" (DB-17) fit the properties TADPS09 must prove (sum within the total or one campaign at its smallest with `rule_note`; no amount below `smallestMinor`). DB-17 departs from the literal text of Q41.1316, 3, which would ask for 120 where the platform takes 130; I agree with it.
- `total` of a budget case is what may run after the day, with the pace and the last campaign counted. It is not always T: `figures.total` is T (DB-02: 1,200 and 1,714). TADPS09 must not mix them up.
- `day.ts` equals section 3 of `TADP-types.md` (compared by script, without spaces and separators).
- Cases of TADPS08a, TADPS09 and TADPS11a hold only decisions of the rules of that step; the last entry of `sums` is the running sum in every case.
- Nothing copied, no new package, no secret, no code that decides.

## Commands, after the change

- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/days-cases.test.ts`: ok, 24 tests passed.
- `node tools/verify.mjs --only lint`: ok (after formatting my test). `--only typecheck` and `--only check`: ok, run before that formatting, which changed line breaks only.
- `node autobuild/steps/tadp-checks.mjs scope`, `free`, `frozen`: ok.
- `tsc` over `days-cases.test.ts` with a temporary config (removed): no error in the files of this step.
- The full `pnpm verify` was not run (contract section 1).

## Left open, for the plan or the owner

The three points under "Open readings without a case" in the step's report stand. The one with an effect on money: a campaign for visits takes part in the Monday split with 0 leads, so it loses up to 20 % each Monday and is the first that line 5 pauses.
