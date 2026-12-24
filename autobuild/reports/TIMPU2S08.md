STATUS: DONE

Verify: exit 0

Every point the reviews left has an answer: nine are repaired, each with a `left:` test in `packages/server/test/intake/documents/harden.test.ts`; the rest is under `Settled:` with its reason. The evaluation, run again, gives the same ceiling as TIMPU2S06. All figures are from the stand-in; no model was asked, there is no key.

## Settled:

Sources are in `packages/server/src/intake/documents/`.

The two gaps the brief names:
- `$5` of `-$5` and `€ 5` of `-€ 5`: TIMPU2S07 had repaired both; each now has a `left:` test. `− € 5` (minus of mathematics and a space) was still open and is repaired.
- `kr 5` of `-kr 5`, also with an ISO code or `US$`: repaired, `answer.ts`, `judgeOpening`. It holds only when a number follows the currency, so `-Rum 5` in a list keeps `Rum 5`, and `- kr 5` keeps `kr 5`.
- `£5.00` of `(£5.00)`: repaired, same place, with or without decimals, when the brackets hold nothing but the amount. `@erp/intake` reads both writings as negative.
- An account the provider refuses: repaired, `extract.ts`, `outcomeOf`. 401 and 403 already ended the run as `unavailable`; 402 was `away` (asked again after 60 s) and a 400 about credit halved every piece to `unread`. Both now end `unavailable`: no `tries` raised, nothing unread, no token or turn of the document counted. One `left:` test each for 401, 402, 403, the 400 with the credit message, a 400 whose type names billing, and an ordinary 400 that stays a failed piece, also when it repeats a document about credit. Not verified: **the wording of the message was never seen from the live provider**; the pattern is in `ACCOUNT`.

`Left for TIMPU2S08:` in TIMPU2S07.md:
- concurrency, a declined turn asked twice with a fallback model: not repaired, see `Left open:`.
- concurrency, a text that splits into more tokens than estimated: not repaired, see `Left open:`.
- `kr 5` of `-kr 5` and `£5.00` of `(£5.00)`: repaired, as above.
- `1 Burger 1 234` loses its price with a notice: not repaired. The text does not say whether the price is `234` or `1 234`; giving `234` would bring back finding 2 of TIMPU2S07 (high), and its test wants the loss.

`Left open` in TIMPU2S07.review.md:
- A new column that only a dropped row filled: repaired, `answer.ts`, `checkPiece`.
- `5` of `5 ½`: repaired. It is a value only when another cell of the row holds the rest, so `2 ½ l milk` with the cells `2` and `½ l` still works.
- `250` of `1′250` (prime): repaired.
- A number whose last digit is struck through: repaired.
- `5.00` of `- £5.00`: not repaired; a hyphen and a space is mostly the sign of a list.
- The same entry in two tables of one answer, or a part of it given by the piece before: not repaired. A document can mean the first, and a piece does not know the rows of another. TIMPU2S07 passed it to TIMPU's preview.
- A value that runs over a found table in HTML, Word and PDF: not ours, see `For TIMPU1:`.

Points earlier reviews saw and left, which no later step had settled, all unchanged:
- S01: a cut name can end in a space, and a capital with no composed form differs from its small letter. `sameName` finds the first; the second is very rare.
- S02a: a piece half of white space is not halved, and with short column names a row can be taken for the header line. The first can only end as `unread` with a notice, the second costs one less useful context line.
- S03: a model that repeats its own word for a table called `Table <n>` makes another table. The brief of S03 wants it so.
- S04: `intake.ai` is not checked here; the caller must do it, as the head of `extract.ts` says.
- S06B: KIMP33 reads the first model and effort of a live report. Recorded in docs/DECISIONS.md.

Small and plain: `request.ts` had a second copy of `comparable` of `names.ts`; it is gone. Exports used only by tests today are the entry points TIMPU will call and what the tests check. Every file has its header, and nothing names an object of the CRM template.

Tests corrected: none

## Ceiling:

475 of 475 rows and 2,072 of 2,072 values right, none extra. No figure differs from TIMPU2S06, so there is no difference to explain.

| | TIMPU2S06 | now |
|---|---|---|
| half tune | 112 of 112 rows | 112 of 112 |
| half read | 104 of 104 | 104 of 104 |
| clean / text | 259 / 216, all right | the same |
| en / sv / de / ar | 285 / 122 / 36 / 32, all right | the same |
| rows through the stand-in | 209 in 20 documents | the same |

- `packages/intake-docs` has not been merged anew: its last merge is track TIMPU1 at S09, before the evaluation was written. The run therefore says nothing about TIMPU1's steps S10 to S12; it must be run again after that merge.
- Invented values: 0 of 438 reached a bundle, as before. Guards: 24 of 24 (22 in TIMPU2S06B; TIMPU2S07 added two cases). No case was added here.
- Sizes on the stand-in: 112 of 112 rows at each of the three sizes; the seconds mean nothing. `LIMITS` is unchanged.

## Left open:

- concurrency, fallback model: the adapter asks a declined turn again by itself, so a wave of four can cost up to twice what `affordable` reserved. Reserving double would end readings with `tokens` that fit the budget the customer agreed to. That is a judgment between overshoot and early stops, and the review did not settle it. It only matters when a fallback model is set.
- concurrency, tokens above our estimate: the overshoot is at most the difference of one wave, since what was really used is counted before the next. How large it is needs a live run.
- `(250,00 kr)`, the currency behind the number, still gives `250,00` and `250,00 kr`, although `@erp/intake` reads the whole as negative. An existing test wants the first, and the brief names only a sign before the currency. For the planner to decide.
- A surcharge in brackets such as `(£1.50)` is now lost, with a notice, unless the model copies the brackets too. This is the price of the bracket rule the brief asks for.
- When the account is refused, the page of the turn stays in `pagesCounted` and one request of the day is used: pages are counted before a turn is sent, as with every `unavailable` or `away`. A later run does not count that page again.

For TIMPU: `@erp/intake-docs` has no entry `./process` with `processRunner` yet, so there is nothing to tell the caller. The tests stay on read-many.ts. An ending `unavailable` can now also mean an account without credit.

For TIMPU1: only the plain text reader gives the rows of a found table line numbers. In HTML, Word and PDF files the lines before and after a found table have consecutive numbers, so a value can still run over the table and we cannot see it (from the review of TIMPU2S07, not tried again here).

For TIMPK: none

## Done when

- `pnpm verify`: run once after the last change to code, tests and docs/DECISIONS.md; `.tmp/timpu2s08-verify.log` ends `verify: ok in 1379.3 s` and `exit 0`.
- Tests under packages/server/test/intake, the ai-eval files and `tools/kpi/test/intake-extract.test.ts`: the step's first check, 605 tests passed. It leaves out `intake-extract.test.ts`, which passed in a run of its own with test/intake (478 tests, before harden.test.ts was written), in the KPI command and in the full verify.
- `harden.test.ts`: 14 tests, all passed. On the old `answer.ts` and `extract.ts`, put in place for one run, 11 of them fail. The other three hold what was right already: 401, 403 and the ordinary 400.
- `node tools/kpi/intake-extract.mjs --print --gate`: exit 0; KIMP33I 0 of 438, KIMP35 100 % (24 of 24).
- typecheck, lint, check, the narrow types and the checks on changed test lines and type-only imports: exit 0 each.
- Time of the new patterns on 14 hostile lines, most of about 20,000 characters: 25 ms at most.

Verify notes: none
Time notes: none; no test with a time limit failed.

Deviations: `request.ts` was changed too, for the second copy of `comparable`. The bracket rule goes against the line of TIMPU2S07 in docs/DECISIONS.md, because this brief asks for it. Six lines `- TIMPU2S08:` were added there.
Skipped: none new; the live run of the evaluation stays item 12.TIMP-4 of docs/HUMAN_TODO.md.
Existing code: nothing searched, the step is about our own lookup; ISO codes come from `isCurrency` of `@erp/money`. No UI was built.
