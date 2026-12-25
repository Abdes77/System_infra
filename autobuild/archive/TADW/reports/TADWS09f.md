STATUS: DONE

# TADWS09f: load the answers of round 2, measure the first try

**Reading of round 2: 58 of 60 (96.7 %) are right at the first try. The target is 57, so it is met.** The 60 answers stand in
their cases as they were written, `standIn` is required for every case, and a test asserts the floor. No answer, rule, prompt line or
brief was changed.

Plan changes needed: none

Rounds: round 1: 53 of 60; round 2: 58 of 60. Two rounds were recorded; the cases hold the answers of round 2.

Tuned on these briefs:
the prompt was tuned against these 60 briefs: it was improved after seeing misses on these same 60 briefs, so this reading may flatter the prompt. The live run `TADW-1` is the independent figure.

Limits of the recording:
- The recording agents had the builder rules, `CLAUDE.md` and their brief in their context.
- They could have opened other files; only their own reports say they did not. All three list "Files opened: none" besides the brief and
  their twenty requests. TADWS09e1 also reports one `git status --short` (it showed `autobuild/state.json`), and TADWS09e2 one
  `git status --short` and `git log --oneline` with five commit titles, both run before their brief's ban on git had been read.
- Each of the three answered twenty requests in one context, where the live model gets each request alone.
- They are models of the same family, not the deployed setting.

## The two misses of round 2

| Case | Line that failed | Cause |
| --- | --- | --- |
| florist-same-day | "Order a bouquet online or come and choose one in the shop" | "one in" is read as a share ("one in three"). A fine line that the rule `words.en.number_unproven.phrase` refuses; it counts as missed |
| food-truck-schedule | "Burnt ends, mac and cheese, zero-regret napkins at the truck." | number word "zero" in a hyphenated word, which the prompt forbids |

No answer has a warning. "one in" is a possible finding for TADWS12: a sharper rule could tell "choose one in the shop" from a share.

## What changed

- `cases/ads.text/*.json`: the 60 briefs got their `standIn` through `recording.ts assemble --round 2`.
- `ads-text/case.ts`: `standIn` is required for every case.
- `ads-text/first-try.ts`: only types. A case read from a recorded round (`--round <n>`) may still lack an answer (`RoundCase`) and
  then counts as not right. `firstTry` and `FIRST_TRY_FLOOR` (57) are as they were.
- `ads-text-cases.test.ts`: at least `FIRST_TRY_FLOOR` of 60 with none unanswered; a case without `standIn` is refused, `firstTry` or not;
  every stand-in of a brief must equal its recording (before, an empty one was passed over). The made-up cases of the tests got a
  stand-in, because the schema now asks for one; what they check is otherwise the same.
- `docs/DECISIONS.md`: three `- TADWS09f:` lines.

## Done when

1. `pnpm test packages/server/test/ai-eval/ads-text-cases.test.ts packages/ads-text packages/server/test/ai`:
   `Test Files 29 passed (29)`, `Tests 1412 passed (1412)`.
2. `first-try.ts --gate`: exit 0, `first try: 58 of 60 (96.7 %), round 2`. `first-try.ts --round 2`, run before the answers were
   assembled, printed the same.
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (30.0 s, 4.6 s, 85.8 s).
4. This report has the four headings.
5. The full `pnpm verify`, once, last, with the script of the gate note:

Verify: exit 0 in 1757 s

   Test files 1483 passed, 26 skipped (1509); tests 56637 passed, 48 skipped (56685); none failed.
   `proof b7d2664074626c6d185ebad73087ca61dabb8dbf`, with a passing entry for `packages/server/test/ai-eval/ads-text-cases.test.ts`
   (44 tests). This step skips no test.

Also checked: against commit d15a684a (TADWS09e3) the 60 briefs differ in `standIn` only, each equal to its file in `round-2`, and the
scripted cases do not differ. `recorded/round-2` and `packages/ads-text` are as in that commit, and `recorded/round-1` as in 8069449c (TADWS09d).

Deviations:
- The script of the gate note ran with one addition: it also printed the exit code and the seconds.
- With `standIn` required, a brief that is added later needs a stand-in of any shape before `recording.ts render` can read it;
  `assemble` then replaces it, and the test fails until it has. `recording.ts` is outside this step and works unchanged.

Skipped: none. The step has no live check; the live reading is owner line `TADW-1` (TADWS14).

Existing code (rule 14): platform-specific, so nothing was searched for or copied.

Screens left out (rule 16): none.
