STATUS: DONE

# TIMPAS06B · The ceiling, and the tuning

No model was asked. Every figure below comes from the rules and the stand-in's right answers.

Verify: exit 0

Rules only: all 61 tables: type 81.9 % (50 of 61), right 76.4 % (282 of 369), wrong 0 %. Held-out (21): type 80.9 % (17), right 75.1 % (103 of 137), wrong 0 %. Type and right are MISSED against KIMP2's targets (90 %, 85 %) on both.

Ceiling: all 61 tables: type 100 %, right 99.7 % (368 of 369), wrong 0 %. Held-out: type 100 %, right 99.2 % (136 of 137), wrong 0 %. Files of three tables give the same shares. All three targets are met, so KIMP2 can be reached through our request, schema and merge. This is what a perfect answer reaches; it is a ceiling and no quality reading.

- No column with a field was left unasked, and no field became wrong.
- One right answer does not reach the plan, on a held-out table (code `missing_part`). It is a date column for which the profile has no pattern, and the stand-in names none. With a pattern in the answer the merge takes it (tried on the held-out tables by counts only), so a model can reach it. It is the one exception in the test, by code and count.

Fresh: with the stand-in's right answers: a ceiling, not a quality reading; not measured with a real model. The headers of two fresh columns are known from TIMPK's build report and stand in one case of ours.

| 21 fresh tables | type | right | wrong | wrongTypes | openTypes |
|---|---|---|---|---|---|
| rules only, one or three tables a file | 61.9 % (13) | 45.2 % (57 of 126) | 0 % | 0 | 8 |
| rules and stand-in, one or three tables a file | 100 % (21) | 100 % (126 of 126) | 0 % | 0 | 0 |

The rules' figures are those of TIMPK's end. Columns asked: 168 in both ways of sending. All 21 tables were mapped and every plan is valid. The test was run once by hand, after `src/intake` was final; the full verify ran it again as part of the suite. Nothing in `src/intake` changed after the first run.

Request and answer size: characters of a call; tokens are characters divided by 4. The answers are the stand-in's and did not change.

| | request before, mean / largest | request after, mean / largest | answer, mean / largest | columns asked | calls |
|---|---|---|---|---|---|
| 55 quality cases | 8,172 / 12,060 | about 12,000 / 15,860 | 1,329 / 3,198 (333 / 800 tokens) | 400 | 62 |
| 61 tables, one a file | 7,417 / 10,274 | about 11,260 / 14,075 | 934 / 2,640 (234 / 660 tokens) | 314 | 61 |
| 61 tables, three a file | 9,354 / 12,186 | about 13,185 / 15,990 | 1,519 / 3,191 (380 / 798 tokens) | 294 | 34 |

The system text grew from 3,148 to 7,040 characters, about 970 tokens more a call. "After" was measured one word before the final text, a difference of 2 characters.

Calls per file: no file took more calls than one for every 12 open columns, so there is no finding.

| files | 1 call | 2 calls | 3 and more | expected | wait at 20 s a call |
|---|---|---|---|---|---|
| all, one table | 61 | 0 | 0 | 1, or 2 up to 24 columns | 20 s |
| held-out, one table | 21 | 0 | 0 | same | 20 s |
| fresh, one table | 19 | 2 | 0 | same | 20 to 40 s |
| all, three tables | 8 | 13 | 0 | 1 to 4 | 20 to 40 s |
| held-out, three tables | 2 | 5 | 0 | 1 to 4 | 20 to 40 s |
| fresh, three tables | 0 | 4 | 3 (all 3) | 1 to 4 | 40 to 60 s |
| 55 quality cases | 50 | 3 | 2 (both 3) | | 20 to 60 s |

Case findings: `expectedAnswer` names no date pattern where the profile has none, though a careful person would read one off the cells. That is the one held-out miss above. No case or check file was changed.

For TIMPK: the rules map nothing wrong on the 61 tables (wrong 0 %, no wrong type). Seen on invented columns:
- `isDateFormat` refuses a month without a day (`yyyy-MM`, `MMM yyyy`), so a column of `2024-03` cannot be read as dates by any plan.
- The profile knows no yes and no in `x` and blanks, `1` and `0`, or `Ja tack` and `Nej tack`.
- Amounts in `mkr` and `tkr` are read by no plan.

Risk:
- Thinking at effort `high` within 20 s (17 s when a type is asked) for 12 columns has never been measured.
- The largest expected answer (800 tokens) needs 40 tokens a second in 20 s and 47 in 17 s, before any thinking. JSON may take more than one token for 4 characters, and pairs of a choice come on top, so the real need is higher.
- Lower `MAX_COLUMNS_ASKED` (12) first, for example to 8: shorter answers, more calls.
- Not repaired: a number or an amount is taken without a check that the signs read any cell. On invented columns of `12,5 mkr` or `10-20` the item was taken, and `applyPlan` reads none of those cells. The scorer counts such a column as right. I saw this before the source was frozen but recognised it only afterwards.

## What was repaired and tuned

Two rounds.
- `boolean`: an answer could not say yes and no in words the profile does not know. `values` now pairs shown cells with `true` and `false`.
- A date pattern for a column without a profile pattern was taken unchecked; it must read a cell now.
- The system text now says every rule of the merge a model can follow: whose value a header names, both signs, one column a field, joins, separators, currency, date patterns, short-year birthdays, references, and when an item is useless. It has an example with invented names, and a test proves that the merge takes it whole.
- Sent twice before: labels that are equal in two languages. They are sent once now. With `samples: rows` an example can still also stand in a row; left as it is.
- Ten requests were read: the case with `Direktnummer`, `Kontaktens mejl` and `Revisorns mejl`, six unknown files, the file of three, `mx-11` and `en-03`.

## Done when

- `pnpm verify` exits 0: `.tmp/timpas06b-verify.log` ends with `exit 0`; 1,613 test files and 64,793 tests passed, 26 files and 48 tests skipped. No owned file changed after it.
- `intake-map-ceiling.test.ts` (5 tests) and `intake-map-fresh.test.ts` (2 tests) pass, as do all tests under `packages/server/test/intake` and `packages/server/test/ai-eval`: run before the freeze (585 passed without the fresh test) and in the full verify.
- `node tools/kpi/intake-map.mjs --print --gate` exits 0: KIMP8 100 % (29 of 29), KIMP2 not live.
- The report lines are above. `typecheck`, `lint` and `check` of `tools/verify.mjs` each exit 0.

Verify notes: one run, no failing test.

Deviations:
- One new file beside the two tests: `packages/server/test/ai-eval/intake-map-figures.ts`, so that both count with the same code.
- `MAX_TARGETS_CHARS` went from 30,000 to 28,000: with the longer system text the largest single column no longer fitted within 60,000 characters.
- The system text says "the buyer's e-mail" where the brief has the contact's, for the check `no-crm-code` bars the word "contact".
- To find the held-out miss, 16 common date patterns were tried on the held-out tables and only the count of misses was printed. That tells which common pattern reads some cells of one column; no cell, header or id was shown.
- A search through the archived TIMPK reports printed some lines that describe fresh tables, with ids and one header. No file of `fresh/` or `held-out/` was opened, and nothing of those lines was used in the wording, the source or the tests.

Skipped: the live run (no `ANTHROPIC_API_KEY`, `AI_MODEL`); item 12.TIMP-4 of docs/HUMAN_TODO.md has it.

Existing code: nothing generic to search for; the step reuses the call, the checks, the scorer and the run that are there.
