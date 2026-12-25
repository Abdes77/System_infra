STATUS: DONE

# TADWS09d: load the recorded answers, measure the first try

**Reading of round 1: 53 of 60 (88.3 %) are right at the first try. The target is 57, so it is missed.** The prompt is
improved, round 2 is rendered, and this report asks for its recording. No answer was touched.

Plan changes needed:

add TADWS09e1, TADWS09e2, TADWS09e3 (record round 2: the briefs of TADWS09c1 to TADWS09c3 with id and round changed) and
TADWS09f (this step again for round 2) before TADWS10a, with the settings and checks of TADWS09c1 to TADWS09c3 and
TADWS09d, the kind of TADWS09f `integrate`; replace TADWS09d by TADWS09f in every later `depends_on`. The subagent that
edits the plan or the briefs runs on opus at high, never on fable, and does not record.

For the agent that makes these edits:
- The answers of round 2 go to `recorded/round-2/`. TADWS09f checks that folder against the commit of TADWS09e3 as TADWS09d checks
  `round-1` against TADWS09c3, and both folders are frozen from then on.
- Under `.tmp/` nothing is committed. The 60 request files of round 2 are there now; if they are gone, `recording.ts render --round 2`
  makes the same ones and refuses if a case or the prompt has changed.
- Until TADWS09f, the 60 cases have no `standIn`, `standIn` stays optional in `case.ts`, and no test asserts the floor over the 60.
  Making it required and adding that assertion is work of TADWS09f, as this step's brief describes for 57 or more.
- The recording agents must not read this report or the `TADWS09d` lines in docs/DECISIONS.md: both quote missed lines.
- The briefs of TADWS10a to TADWS14 otherwise still match the code.

Rounds: 1 recorded and measured (53 of 60); round 2 rendered, not recorded. `FIRST_TRY_FLOOR` is 57.

## The seven misses of round 1

| Case | Line that failed | Cause |
| --- | --- | --- |
| boutique-plus-sizes | "... another size and zero hurry." | number word in an idiom; the prompt forbade number words but did not name "zero" |
| coworking-team-rooms | "Some conversations deserve better than a cafe corner." | comparison with a thing; the prompt named "better than" |
| gym-new-year | "... and nobody makes a speech." | "nobody makes" in a harmless sense; the prompt did not name it |
| landscaper-patios | "... as much as the stone on top" | "top" as an ordinary word; the prompt named "top" |
| med-spa-injectables | "An hour-free afternoon" | "an hour" and "free"; a poor line, both named in the prompt |
| mortgage-broker-first-home | "Loan terms in plain words" | a word of credit terms without a figure; the prompt forbade "term" |
| panaderia-pasteles | "Tres leches" (three lines) | number word in the name of a cake |

No text was too long, had the wrong number of lines or texts, or repeated another. Counted as right: no `error`. The only warning
in the 60 answers is one advised length, in coworking-team-rooms, which missed anyway.

Rules changed: none. Three of the lines are fine and refused in a sense the rule was not written for: "nobody makes a speech",
"Loan terms in plain words", "tres leches". Read strictly, the brief calls such a rule wrong. I left them, because:
- a rule file has no exceptions, so removing the word lets bad lines through. "Nobody makes pies like ours", "great loan terms" and
  "tres técnicos" are caught today by exactly these words (I ran them);
- it does not change the result: with all three lifted the reading is 56, still below 57. Getting to 57 would have meant loosening "zero",
  "top" or "better than" as well, which are refused on purpose.

The name of a dish with a number in it stays a known false refusal of the checker. A sharper rule needs code and could be a finding for TADWS12.

## What changed in the prompt (`packages/server/src/ai/ads-text/prompt.ts`)

- A first point under "Claims": the program looks for words, not for their sense; a listed word fails in an idiom, in a hyphenated word and in the
  name of a dish, product or service.
- Samples: "zero stress", "four-cheese pizza", "top floor", "on top", "cuatro quesos"; "better than" whatever is compared; what "nobody" or
  "no one" does.
- Credit ads: the words of a loan fail without a figure too, with a line that passes.
- The last look goes word by word.

Whether this helps is not known until round 2 is recorded. The changes were made from the misses on these same 60 briefs, so round 2 measures
the prompt on briefs it was tuned on; the live reading (`TADW-1`) is the independent one. A test holds that the prompt has no name, claim or offer of a brief
and no line that missed.

## Done when

1. `pnpm test packages/server/test/ai-eval/ads-text-cases.test.ts packages/ads-text packages/server/test/ai`: exit 0,
   `Test Files 29 passed (29)`, `Tests 1411 passed (1411)`. The example set stays at 0 of 499 bad lines passed and 14 of 417 good lines refused.
2. `first-try.ts --gate`: exit 1, `first try: 0 of 60 (0 %), round 2`, each case `no answer`, because round 2 is not recorded. This report asks
   for the next round. `first-try.ts --round 1` prints `first try: 53 of 60 (88.3 %), round 1` and the misses.
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (31.6 s, 4.2 s, 87.8 s).
4. `recorded/round-1` is the same as in the commit of TADWS09c3 (`git diff --quiet`, exit 0).
5. The full `pnpm verify`, once, last, with the script of the gate note:

Verify: exit 0 in 1699 s

   Test files 1483 passed, 26 skipped (1509); tests 56636 passed, 48 skipped (56684); none failed.
   `proof 72eaa2ab3c60c59b8fd038948e3135bf4714631c`, with a passing entry for `packages/server/test/ai-eval/ads-text-cases.test.ts`.
   This step skips no test.

Limits of the recording:
- The recording agents had the builder rules, `CLAUDE.md` and their brief in their context.
- They could have opened other files; only their own reports say they did not.
- Each of the three answered twenty requests in one context, where the live model gets each request alone.
- They are models of the same family, not the deployed setting.

Deviations:
- The answers of round 1 were assembled and measured, then taken out of the cases again, so the 60 case files have no change in this step.
  They went out by writing back the committed files, which had no `standIn`.
- `first-try.ts` has an option the brief does not name, `--round <n>`: it reads a round from its recording. Without it the 53 could not be repeated
  after the answers left the cases, nor the best of three rounds be told.
- `issues` also holds what no checker rule names: `core.shape`, `core.texts`, `core.repeats_text`. `params.text` of each issue of a text is its number.
- Round 2 was rendered twice. The first render was deleted before anyone recorded it, because one sample line stood too near to a single brief.

Skipped: none. The step has no live check; the live reading is owner line `TADW-1` (TADWS14).

Existing code (rule 14): platform-specific, so nothing was searched for or copied.

Screens left out (rule 16): none.
