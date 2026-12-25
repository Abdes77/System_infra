# TADWS14 · Review

Two small inaccuracies in the new sections, both fixed (wording only, no behaviour, so no test). Nothing else needs a change.

## Found and changed

| # | Severity | Problem | Change |
| --- | --- | --- | --- |
| 1 | Low | `docs/ARCHITECTURE.md`, "Ad text": only "a claim of one bare word" was said to lift no word. An own brand of one bare word lifts none either (`factsOf`; run: brand "Best" still gives `superlative_unproven`, brand "Guaranteed" still gives `guarantee`). Whoever fills `facts.brands` (track TADA) needs to know | the sentence now says "claim or own brand" |
| 2 | Low | `docs/HOWTO.md`, "Add a language": only `exampleSchema` was named; `FRAMES` in `test/examples.ts` also needs a text for each language | step 1 names both |

## Checked

- The nine checks of the step in `autobuild/plan.json`, after the edits: each exit 0; among them
  `node tools/checks/findings.mjs --report` and `node tools/verify.mjs --only check` (`verify: ok`). A full `pnpm verify` was
  not run: the gate note of the brief says this documents step neither runs nor asks for one.
- Against the code: the package's exports, types and rule files; 149 rules, 30 unconfirmed, and the 30 ids listed under
  `TADW-2`; the order of the checks; the rules with `unlessProven`; the steps, time limits and error handling of
  `writeAdTexts`; the task row; 121 case files; the symbols and test files the two how-tos name.
- Against the reports and `autobuild/kpi.json`: the KPI table, the K6 figures, the rounds (53, 58, 57), the limits of the
  recording, the known gaps of TADWS12 and TADWS12b, the two commits of the FABLE_OWED line.
- Only documents and `autobuild/` files changed in the step; no line of another track was removed or rewritten. No secret,
  nothing copied, no frozen contract file.
