STATUS: DONE

# TADWS06 · Restricted categories and forbidden content

Built in `packages/ads-text`: rules for the eight codes in `src/rules/words.en.json` and `words.es.json`; in
`src/check.ts` the whole-text error `core.political`, the check of `businessName` for `platform_name` and `shocking`, and
`core.shocking` for a word hidden behind asterisks ("sh*t"); the new `test/categories.test.ts`; `OPEN_CODES`.

**The main limit:** the rules are word lists, so new wordings slip through. In four rounds I wrote bad lines and only then
ran them; 24 % to 37 % passed each time (figures below). No person looks at a text before it is sent, so please read
"For the reviewer".

## Done when

- **`pnpm test packages/ads-text` passes**: `Test Files 10 passed (10)`, `Tests 740 passed (740)`.
  - `categories.test.ts` (271 tests) has for each code refusals and near misses in both languages, both ways to
    `political`, `platform_name` and `shocking` on `businessName` (and the other codes not), and `discrimination` and
    `credit_terms_missing` in their categories only.
  - `OPEN_CODES` holds exactly the seven codes the brief leaves to TADWS07.
  - `.tmp/ads-text-examples.json` is written: `badPassed` 74 of 421, all of open codes; `goodRefused` 3 of 395.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each; `check` once more after the last
  change of a document.
- **Full `pnpm verify`** with the gate note's script, on the final files:

Verify: exit 0 in 1659 s

  `Test Files 1392 passed | 26 skipped (1418)`, `Tests 51178 passed | 46 skipped (51224)`, no failed test;
  `proof 261a8025a8cbf475a1196af545f348d3d3599916`, with `categories.test.ts` passed in it. The hash was computed again
  afterwards and is the same. This step skips no test.

  **This was the third run; the first two failed**, on the same files, each time in
  `packages/server/test/isolation/print.test.ts`: "T10A case 8: tenant job print.render …" went over its limit of
  5,000 ms (5,005 and 5,010 ms). In the first run "T10A case 8: tenant job print.outputs.cleanup …" failed after it. The file passed
  alone every time. The slow test takes 4.1 to 5.0 s alone, and took 4.7 s in the run that passed. The full runs since about 04:00
  are roughly 30 % slower than those before. This step does not touch that code, the test or its limit; the test can fail again at any
  later gate. Between the runs I compacted the local test database (`vacuumdb --full`, no data removed); it
  did not make the test faster.

## For the reviewer

- **How much slips through.** The first draft, written before the example files were opened, let 28 of the 149 bad examples of
  these codes pass. Then came my own lines:

  | Round | Bad lines | Passed at first |
  | --- | --- | --- |
  | 1 | 255 | 68 (27 %) |
  | 2 | 149 | 55 (37 %) |
  | 3 | 137 | 38 (28 %) |
  | 4, usual advertising phrases | 104 | 25 (24 %) |

  After each round the lists were extended, so two of these lines still pass under their own code, and both are refused under
  another one. That says nothing about the next new line: expect about one in four to pass. The weakest codes were
  `personal_attribute`, `health_claim` and `shocking`. A better net needs more than words, for example a second look by the model
  that writes the text; that is outside this step.
- **Good lines.** Of 359 ordinary lines of my own (in 3 sets) 3 are refused at the end: "Shotgun seat", "Tobacco Road diner" and a
  bare "Vota", which I had put among the good lines by mistake.
- **Three good examples are refused**, and stay in the set as good lines: "Vote for your favorite pie …", "Is your cat
  overweight? …" and "… a lawyer about your debts …". The rule format cannot tell them from the bad ones. With the 11
  that TADWS05 reported, 14 of the 19 allowed lines (5 %) are used; TADWS07 has 5 left.
- **`credit_terms_missing` is not complete**: three bad examples with figures only ("Loans at 9.5%") pass, and two good ones with
  proven full terms are refused, until TADWS07.
- **Size.** The two files have 26,384 lines (24,940 words and phrases), because the frozen format has no patterns and each form
  is written out. I built the lists with a throw-away script that is not in the repository; from now on the JSON files are the
  source. Loading the package took about 0.3 s in a trial; a line of about 100,000 characters took 90 to 170 ms, a usual text
  under 1 ms.
- The Spanish words were written by the builder and read by no native speaker.

## Sources

Pages opened for this step, and how, are in `docs/research/advertising-text-rules.md`. `confirmed: false` are
`personal_attribute` (only Meta asks for it) and `platform_name` (no page forbids every platform's name). Of the FTC's
health guidance the first 100,000 of 127,723 characters were read. That income from public assistance is a prohibited reason
stands in 12 CFR 1002.2(z), which was not opened; the row says so.

## Corrected expectations:

None.

## Deviations:

- `core.shocking` is found by code and not by a word rule: the schema of the rule files refuses `*` in a word.
- With the category `political` the political words are not looked for, so that there is one error.
- Some words are stricter than the law or the page: "55+" for homes, "no down payment", credit repair, "Botox".

The choices are in `docs/DECISIONS.md` (nine `TADWS06` lines).

Rule 14: no search for existing code; the lists are this product's own rules and the matcher exists. No file was
copied and no dependency added. No UI was built or left out.

## Skipped:

None.
