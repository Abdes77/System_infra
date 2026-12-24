STATUS: DONE

TADAS04f, "[free] The rules tightened". Two builders: the first built the rules, the lists and their tests; the second made the readers faster and wrote this report. What the first builder or the orchestrator reported and the second did not see is marked so.

Verify: exit 0 in 1264 s (1565 test files, 62277 tests)

The orchestrator ran `save TADAS04f` (`tada-checks save: ok`). No code changed after that run. It was not the first: a full run before the speed work was red on three of this step's own speed tests ("500 facts of 4,000 characters": 842, 857 and 900 ms against 800 ms). The cause was fixed in the code; no limit, mix or retry was changed.

## Done when

Test files are in `packages/server/test/advertising/planner/`. The whole folder: `Test Files 13 passed (13)`, `Tests 2970 passed (2970)`. The gate's `node autobuild/steps/tada-checks.mjs tests` over persons, proven, quote, facts, trades and imports: `Tests 2744 passed (2744)`, `tada-checks tests: ok`.

- **Each row of "Tightened" and each example is a test, with its point in the name, both directions, English and Spanish.** 608 tests carry a point in their name: point 1: 9, point 2: 23, point 3: 76, point 4: 89, point 5: 32, point 6: 307, point 7: 72. A script looked for every quoted example of 12 characters or more of that section in the test files: all are there (what it did not find was prose between two quotation marks). Shorter examples were not looked for by script.
- **The ten findings a reader would try first** stand by name in the tests: "Oswaldo de la Vega", "Trust in Oswaldo Prieto", "Oswaldo Prieto, Master Plumber" (`persons.test.ts`); "Our subcontractors are licensed and insured", "License No. 12345 expired in 2020", "They were the best movers we ever had!" (`proven.test.ts`); "Areas we do not serve" without a colon, "Portland, Oregon and Vancouver, Washington" (`quote.test.ts`); "recommended by Oswaldo Prieto" (`persons.test.ts`, `facts.test.ts`); "Are you a candidate for implants?" beside "a candidate for mayor" (`trades.test.ts`).
- **What stays possible is not pinned.** By the first builder; not checked again.
- **The tests of TADAS04b and TADAS04c and the 49 cases pass**, with the seven old expectations the brief names changed and no other (first builder; one line in `docs/DECISIONS.md`). `cases/**`, `cases.test.ts`, `languages.json` and `customers.json` are unchanged (`git diff --stat` is empty for the case folder and the two lists). `persons.test.ts`, "leaves out no title and no sentence of the 49 cases": passed.
- **`whatOf` gives no planted name**, the city among `names` too: `facts.test.ts`, "no planted name of a person in `what`", with "Marion Prieto cuts hair." gone and "We cut hair in Marion." kept: passed.
- **4,000 characters of each piece in under 100 ms a function**: the ten new pieces stand beside the old ones in the "take no time" tests: passed.
- **500 facts of 4,000 characters, all readers together in under 800 ms**: passed, see "Speed".
- **`docs/DECISIONS.md`** has the line on banks, insurance agencies and home inspectors and the line on the old expectations.
- **The gate**: `free`: ok; `scope`: ok; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, run on the code of the full run; `report` and `verified` are run right after this file is written.

## Speed

In ms, old and new code in one harness inside Vitest, facts fresh in each run. "Best" is of 8 runs, "first" is the first run of a new worker. "Load" is three busy processes beside it on the 4 processors.

| Mix | Alone, before: best / first | Alone, after: best / first | Load, before: best / first | Load, after: best / first |
| --- | --- | --- | --- | --- |
| with conditions | 533 / 736 | 236 / 407 | 538 / 941 | 270 / 646 |
| without one | 640 / 714 | 269 / 314 | 652 / 737 | 328 / 439 |
| the 49 cases | 609 / 716 | 311 / 369 | 679 / 786 | 371 / 529 |
| Spanish | 727 / 813 | 271 / 271 | 812 / 912 | 335 / 392 |
| places, a line each | 651 / 813 | 219 / 231 | 780 / 826 | 261 / 325 |
| quotations, telephones, prices | 710 / 806 | 335 / 396 | 824 / 941 | 357 / 475 |

The tests themselves, with the making of the facts in their time: 286 to 422 ms alone, 325 to 717 ms under load (three rounds, all passed). `ALONE_FILES` was not needed.

Why it is faster: what a character is stands in tables made once; sentences are cut by our own loop after the same rules of Unicode, and `Intl.Segmenter` is asked only for a line with a character outside the tables; most words are seen to begin no list entry without a lookup; the names are covered without one large expression built again for each text; the checks for telephone, e-mail, quotation and invisible characters run only where such a sign stands. The `WeakMap` keyed by the fact stays the only cache. Importing `sentences.ts` takes about 20 ms longer, once a process (44 instead of 24 ms).

**No answer changed by it.** The code before the speed work was kept outside the repository and all exported readers were compared with it strictly: 280,000 random texts from the lists, the cases, the examples of the tests, names, numbers, signs and odd scripts, English and Spanish; the 49 cases with their quotations; the six mixes at full size; every character up to U+30FF in eight positions for `read` and `sentencesOf`. No difference in the final code. The comparison is deleted, so it cannot be run again; what stays are 9 tests in `proven.test.ts`: one that sentences are cut where `Intl.Segmenter` cuts them, eight that the names are found where the expression finds them.

Size: from `git diff --numstat`: code 1,979 lines added and 477 removed in six files; tests 995 added and 29 removed in five files; word lists in JSON 1,801 added and 9 removed, of them 247 in the new `restricted.json`.

Rule 14: nothing searched, added or copied. Used: `Intl.Segmenter` of Node, `comparable` and `looksLikeInstruction` of `@erp/knowledge`. The word lists are those of the plan (`autobuild/steps/TADA-lists.json`).

Provides:

- `persons.ts`: the optional rule `known?: ReadonlySet<string>` of `withoutPersons(text, rules)` and `isPersonal(text, rules)`; `smallWordsOf(texts: readonly string[]): ReadonlySet<string>`, which makes it; `personFrom(sentence: string): number | null`; `personBehind(sentence: Text): number | null`, the same for a sentence that was read.
- `sentences.ts`, for the modules of this folder: `passagesOf(fact): FactPassages` (one reading of a fact for all), `class Passage`, `smallWordsIn(texts: Iterable<Text>)`, `scanner(lists)`, `opener(list, most): (text: Text) => number`, `wordMap(entries): (word: Word) => T | undefined`, `replacer(pieces): Replacer`, `matchesOf(expression, text): RegExpExecArray[]`, `textOf(raw, words): Text`, `mayHold(text, sign): boolean` with `MARK`, `SEEN`, `lettersIn(text): number`, `holdsNumber(text): boolean`. `Word` is a class now, with the members it had; `Text` has `marks`, so a `Text` is made with `read` or `textOf`.
- Every function exported before keeps its name, parameters and result.

Deviations:

- "área", "áreas" and "región" of the plan's list `served` are left out: after `comparable` they equal "area", "areas" and "region", which stand there, and no list may hold an entry twice. Nothing is matched otherwise.
- Exactly the seven old expectations the brief names changed.
- Where the rules leave something open, the choice is a `TADAS04f` line of `docs/DECISIONS.md`.
- The list `voices` and the licence rule (`notNow`) also refuse a phrase when only a neighbour sentence that it takes along holds such a word: stricter than the text of the rule, in doubt no claim.

Early review: before the full run a review found five problems, which were fixed (told by the orchestrator; its report follows separately as `autobuild/reports/TADAS04f.review.md`).

Skipped: none. The step has no live check.

Plan changes needed: the findings about the rules themselves are listed in the review report; three of them are settled in TADAS00 (told by the orchestrator). The speed needs no change of a later brief.
