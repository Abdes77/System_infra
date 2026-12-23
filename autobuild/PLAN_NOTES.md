# Plan notes of track TLFK

For the session that runs the plan. 18 steps; builders read only their brief.

## Waves

| Wave | Steps side by side | Files each owns in `packages/finder` (tests carry the same name) |
| --- | --- | --- |
| 1 | TLFKS01 | everything shared: package files, `src/types.ts`, `src/index.ts`, 13 empty module files, `src/internal/{hash,canonical,words,domain,languages,dates}.ts`, `test/{gate.mjs,random.ts,purity,surface}`; the entries in the lists outside the package, `pnpm-lock.yaml` |
| 2 | 02a, 02b, 03, 04a, 05, 06, 08, 10, 11a, 11b, 12a | 02a `test/law.cases.ts`, `test/law.reference.ts`; 02b `test/money.cases.ts`; 03 `src/plan.ts`, `data/plan-words.json`; 04a `src/same.ts`, `internal/keys.ts`, `data/key-rules-1.json`; 05 `src/form.ts`, `src/address.ts`, `data/{legal-forms,general-addresses}.json`; 06 `src/law.ts`, `data/law.json`, HUMAN_TODO 39-1; 08 `src/share.ts`; 10 `src/score.ts`; 11a `src/days.ts`, `data/{holidays,zones}.json`; 11b `src/answer.ts`, `data/{answer-phrases,quote-marks}.json`; 12a `internal/letter-claims.ts`, `data/claim-words.json` |
| 3 | 04b, 07, 09, 12b, 13 | 04b `test/same-pairs*`, repairs in `same.ts`; 07 `src/guard.ts`; 09 `src/money.ts`; 12b `src/letter.ts`, `data/letter-words.json`; 13 `src/fixed.ts`, `internal/rule.ts`, `data/{fixed-texts,rule-hashes}.json` |
| 4 | TLFKS14 | measures, documents; alone in the container |

- First in wave 2, because wave 3 waits for them: 02a, 06 (07 and 13), 02b (09), 04a (04b), 12a (12b).
- `ab.mjs` runs steps one after another. For a wave, give each builder a worktree of its own, or one tree and run the gates when all builders of the wave are done: typecheck, lint and check read the whole tree. `docs/DECISIONS.md` is the only file that several steps of a wave touch (a line at the end of one section): keep both sides.
- Merge the present `main` before TLFKS14.
- `autobuild/steps/types.ts.txt` and `money-rules.md` belong to the briefs. TLFKS01's gate compares the first byte for byte.

## Decided in the plan (types: `autobuild/steps/types.ts.txt`)

- `ShareState` is one row (tenant and month) with its holds and a phase `open`, `stopped`, `closing`, `closed`; outside amounts come in with the event (`GrantFacts`). `month_turned` is for the new row, `close` for the old one. All rules: `steps/money-rules.md`; tried with a throwaway model, its worked numbers and 100,000 random histories hold.
- `closing`: design 4.3 says a row "closes with its last hold" and "a closed month counts 0". A charge not booked at that moment would be seen by nobody, so the row closes when the last hold is settled **and** booked.
- With lead finding off, `claimed` is what is held or charged (TLFM Q39.502); the kernel's spec names only `open`.
- `shareOf` answers `'not_running'` when the order does not run: the table of 4.2 has no number for it. `shareBp` stays the table's share under `'capacity'`; no price is `'too_small'`.
- The law table's cases use a table of their own, so that a row closed by TLFKS06 breaks nothing.
- Duties: the same four for calls, as Q39.107 says "always".
- Hashes are FNV-1a over UTF-8: 53 bits for the order, 128 bits for plan and rule. SHA-256 would need a third package, which Q39.101 excludes.
- `FinderPlanContext`, `LetterContext`, `FixedPart`, `StopFacts`, `StopPage`, `CallerFacts`, `BrakeFacts` hold plain data, no function. `brakeOf` gets the numbers of the letters, since counts alone cannot say "of the last 100".
- `fixedLanguageOf`: a plan has one language and many countries, and an approval covers a country's own languages only.
- Name keys leave the country out and remove the endings of all countries; else one business has two keys.
- Only Sweden's number says a legal form.
- New public names beside the design's: `emptyShare`, `SHARE_RULE`, `lawRowOf`, `openCountries`, `fixedLanguageOf`, `fixedTexts`, `stopPage`, `callerText`.
- `too_few_places` is a warning, every other plan problem an error.

## Split against the spec's outline

02 (cases of the guard; of the money), 04 (code; 200 pairs), 11 (days; answers), 12 (sources of claims; form): each would pass 770 lines or holds two subjects.

## Warnings of `validate`

No `harden` step: the package has no input from a network and no rights; broken input is part of steps 03, 11b and 12b. No `integrate` step in M1 and M2: every step has its own review, and TLFKS14 joins the parts (`complete.test.ts`) and reads the combined diff.
