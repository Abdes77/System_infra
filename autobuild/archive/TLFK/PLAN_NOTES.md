# Plan notes of track TLFK

For the session that runs the plan. 19 steps; builders read only their brief.

## Waves

| Wave | Steps side by side | Files each owns in `packages/finder` (tests carry the same name) |
| --- | --- | --- |
| 1 | TLFKS01a | package files, `src/types.ts`, `src/index.ts`, 13 empty module files, `test/{gate.mjs,purity,surface}`; the entries in the lists outside the package, `pnpm-lock.yaml` |
| 2 | TLFKS01b | `src/internal/{hash,canonical,words,domain,languages,dates}.ts`, `data/shared-hosts.json`, `test/random.ts` |
| 3 | 02a, 02b, 03, 04a, 05, 06, 08, 10, 11a, 11b, 12a | 02a `test/law.cases.ts`, `test/law.reference.ts`; 02b `test/money.cases.ts`; 03 `src/plan.ts`, `data/plan-words.json`; 04a `src/same.ts`, `internal/keys.ts`, `data/key-rules-1.json`; 05 `src/form.ts`, `src/address.ts`, `data/{legal-forms,general-addresses}.json`; 06 `src/law.ts`, `data/law.json`, HUMAN_TODO 39-1; 08 `src/share.ts`; 10 `src/score.ts`; 11a `src/days.ts`, `data/{holidays,zones}.json`; 11b `src/answer.ts`, `data/{answer-phrases,quote-marks}.json`; 12a `internal/letter-claims.ts`, `data/claim-words.json`, `test/letters-good.ts` |
| 4 | 04b, 07, 09, 12b, 13 | 04b `test/same-pairs*`, repairs in `same.ts`; 07 `src/guard.ts`; 09 `src/money.ts`; 12b `src/letter.ts`, `data/letter-words.json`; 13 `src/fixed.ts`, `internal/rule.ts`, `data/{fixed-texts,rule-hashes}.json` |
| 5 | TLFKS14 | measures, documents; alone in the container |

- First in wave 3, because wave 4 waits for them: 02a, 06 (07 and 13), 02b (09), 04a (04b), 12a (12b).
- **How a wave runs:** each builder works in a git worktree of its own. The calling session copies the step's owned files, its report and its lines for `docs/DECISIONS.md` (in the report under `Decisions:`) into the main tree and runs the gate there, one step after another. No builder or reviewer runs the full `pnpm verify` before TLFKS14, although the review prompt of `ab.mjs` says so; the briefs say what takes its place. Outside the package, wave 3 touches only `docs/DECISIONS.md` and, by 06, `docs/HUMAN_TODO.md`.
- A fault in a file of 01a or 01b: the calling session repairs it in the main tree between two steps and runs `gate.mjs internal internal.node same same.node`.
- A change of `src/money.ts` after the review of TLFKS09 is reviewed on Fable before the merge.
- `autobuild/RULES.md`, "Network: no other host", is out of date; a track does not edit it, so 06, 11a and 13 say it in their briefs.
- Merge the present `main` before TLFKS14.
- `autobuild/steps/types.ts.txt` and `money-rules.md` belong to the briefs. TLFKS01a's gate compares the first byte for byte.

## Decided in the plan (types: `autobuild/steps/types.ts.txt`)

- `ShareState` is one row (tenant and month) with its holds and a phase `open`, `stopped`, `closing`, `closed`; outside amounts come in with the event (`GrantFacts`). `month_turned` is for the new row, `close` for the old one. All rules: `steps/money-rules.md`; tried with a throwaway model: its worked numbers and 100,000 random histories hold.
- A release or loss lowers `granted` with `reserved`: room comes back only through `grant`. A fall with unknown figures lowers to what is used. Money that comes in does not start a stopped row again; `plan` above 0 does. **For TLFM:** send the present `plan` before each `grant`; `paidDays` for every month with an open row and the present and next one; `othersOpenMinor` without the row's own month; make the new month's row in the transaction that closes the old one.
- `closing`: design 4.3 says a row "closes with its last hold" and "a closed month counts 0". A charge not booked at that moment would be seen by nobody, so the row closes when the last hold is settled **and** booked. `close` lowers all three amounts to what is used, so that the database, which knows only `open` and `closed`, gives the same view.
- With lead finding off, `claimed` is what is held or charged (TLFM Q39.502); the kernel's spec names only `open`.
- `shareOf` answers `'not_running'` when the order does not run: the table of 4.2 has no number for it. `shareBp` stays the table's share under `'capacity'`; no price is `'too_small'`.
- The law table's cases use a table of their own, so that a row closed by TLFKS06 breaks nothing.
- Duties: the same four for calls, as Q39.107 says "always".
- Hashes are FNV-1a over UTF-8: 53 bits for the order, 128 bits for plan and rule. SHA-256 would need a third package, which Q39.101 excludes.
- `FinderPlanContext`, `LetterContext`, `FixedPart`, `StopFacts`, `StopPage`, `CallerFacts`, `BrakeFacts` hold plain data, no function. `brakeOf` gets the numbers of the letters, since counts alone cannot say "of the last 100".
- `fixedLanguageOf`: a plan has one language and many countries, and an approval covers a country's own languages only.
- The domain of an e-mail address gives a domain key too (unless shared): a stop is for the whole domain.
- Keys of version 1 are bound to the installed `tldts` and `libphonenumber-js` and to a frozen function; the procedure for an update is in TLFKS04a.
- `sameOwnDomain`: on a shared host (`firm.wordpress.com`) only the whole host is one's own.
- `ruleHash` also covers what the code makes of the texts with sample values. `stopPage` takes the country, for the authority to complain to; where data was found is a page or open data (**for TLFG, TLFL, TLFS**).
- Name keys leave the country out and remove the endings of all countries; else one business has two keys.
- Only Sweden's number says a legal form.
- New public names beside the design's: `emptyShare`, `SHARE_RULE`, `lawRowOf`, `openCountries`, `fixedLanguageOf`, `fixedTexts`, `stopPage`, `callerText`.
- `too_few_places` is a warning, every other plan problem an error.

## Split against the spec's outline

01 (package; helpers), 02 (cases of the guard; of the money), 04 (code; 200 pairs), 11 (days; answers), 12 (sources of claims; form): each would pass 770 lines or holds two subjects.

## Warnings of `validate`

No `harden` step: the package has no input from a network and no rights; broken input is part of steps 03, 11b and 12b. No `integrate` step in M0, M1 and M2: every step has its own review, and TLFKS14 joins the parts (`complete.test.ts`) and reads the combined diff.
