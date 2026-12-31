# Review of TIMPU2S08

Four problems found, all repaired: 0 critical, 0 high, 3 medium, 1 low. The sources are in `packages/server/src/intake/documents/`, the tests in `packages/server/test/intake/documents/harden.test.ts`, each titled `left:`. Three new tests and one extended test cover them; those four fail on the sources of the step and pass now.

1. medium: the minus was still lost when the value begins at the sign of a currency with letters: `$5` was given from `-US$5`, `-A$5` and `(US$5)`. `answer.ts`, `judgeOpening` and `markStart`: the letters belong to the currency, and the sign or bracket is looked for before them.
2. medium: the minus was still lost when more than one space stands between the currency and the number: `kr 5` and `5` were given from `-kr  5`. The search joins runs of spaces, the sign rule allowed only one. `answer.ts`, `MAY_GAP` and `amountStart`.
3. medium: two more refusals of the account were taken for a bad request, so every piece would be halved to `unread`: "You have reached your specified API usage limits" and "This organization has been disabled", both a 400 `invalid_request_error`. `extract.ts`, `ACCOUNT`. The wording is from memory of the provider's public messages; like the credit message, it was **not seen from the live provider**.
4. low: an ordinary 400 that repeats the document between single quotes could end the reading as `unavailable` when the document speaks of credit. `extract.ts`, `QUOTED`: a single quote that opens a quotation ends the part that is looked at; the apostrophe of `can't` does not.

A third new test holds the time of long runs of currencies and spaces, because problem 2 widened a pattern; it passes on the old sources too. Two lines `- TIMPU2S08: (review)` were added to `docs/DECISIONS.md`.

Tests corrected: none. The step and this review removed or changed no line of a test that existed before the step. One case was added to the step's own test of the ordinary 400.

No frozen contract file changed. No file was copied, so `THIRD_PARTY.md` needs no row.

## Left open

- The rule for ISO codes, which the brief asks for, also meets English words that are codes: `ALL 5 items` of `-ALL 5 items` and `TOP 3 dishes` of `-TOP 3 dishes` are lost, with a notice. It needs a list whose hyphen has no space behind it and the word in capitals.
- `5` of `kr-5` is still given: a hyphen after a letter counts as a part of a code, as in `F-201`. So are `Rs 5` of `-Rs 5` and `zł 5` of `-zł 5`; `@erp/intake` does not know these two as currencies either.
- `5` of `5 1/2` is still given; only the fractions that are one character are covered.
- `kr 5` of `( kr 5 )`, with spaces inside the brackets, is still given.
- What the step lists under `Left open:` (fallback model, tokens above our estimate, `(250,00 kr)`, prices in brackets) is described correctly there. The first two are choices between overshoot and early stops, and I did not settle them. A price written `Soup (£5)` is now lost with a notice unless the model copies the brackets: the brief asks for the rule, but it will be seen on menus.

## Checked

- Read: the step's diff, `answer.ts`, `extract.ts` and `harden.test.ts` whole, the report, the review of TIMPU2S07, the error paths of `adapters/model.ts` by search, and `splitMark` of `@erp/intake` for which writings it reads as negative.
- By reading, nothing to repair: the end of a run on 401, 402 and 403, the counts of a refused wave, the message is neither kept nor logged, the column of dropped rows, the fraction groups, the struck-through digit, the one copy of `comparable`.
- `packages/intake-docs` has no merge after TIMPU1S09, as the report says.

## Commands run after the last change

- All checks of this step from the plan: exit 0 each. Among them `node tools/kpi/intake-extract.mjs --print --gate` (KIMP33I 0 of 438, KIMP35 24 of 24), typecheck, lint and check.
- `pnpm test packages/server/test/ai-eval tools/kpi/test/intake-extract.test.ts`: exit 0, 361 tests passed.
- `pnpm test packages/server/test/intake`: 372 tests passed.
- For the proof that the new tests fail, the step's `answer.ts` and `extract.ts` were put in place for one run and then replaced by the reviewed files, before the runs above.
- The full `pnpm verify` was not run, as the brief tells the reviewer. The builder's `Verify: exit 0` is from before these changes; the next builder's run covers them.
