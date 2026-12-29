STATUS: DONE

Under a money field, a header that says a scale by a word, by letters fused to its currency or by a power of ten is a
question in the rules, and the merge refuses the model's money field there with `bad_currency`. Nothing is multiplied.

## Done when

- `pnpm verify` exits 0: run whole in the background, log `.tmp/timpas08e-verify.log`: 65,061 tests passed, 48 skipped,
  `verify: ok in 1266.6 s`, `exit 0`. No source, test or document is newer than that log; only this report is.

Verify: exit 0

- The new test files pass (40 tests, all titled `header scale rule:`): `packages/intake/test/header-scale-rule.test.ts`
  (33) and `packages/server/test/intake/ai-map-header-scale-rule.test.ts` (7). With the old source put back, 23 of the
  40 fail; the other 17 hold what must read as before.
- `pnpm test packages/intake/ packages/server/test/intake/ packages/server/test/ai-eval tools/kpi/test/intake-map.test.ts`:
  exit 0, 51 files, 2,920 tests passed.
- `node tools/kpi/intake-map.mjs --print --gate`: exit 0; KIMP8 100 % (30 of 30); KIMP2 has no value (no model key).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.

## What was built

- `shapes.ts` and `ai-map-request.ts` hold the same block of code. `saysScale` asks three small readers: `saysWord` (a
  scale word; a mark such as `k` or `bn` at a code or sign, after `in`/`i`, or in brackets), `isFused` (a scale and a
  currency joined, in either order, also to a word for the amount, also with digits after it) and `saysPower` (1,000 and
  up, plain, grouped or cut to noughts). `propose.ts` and `ai-map-answer.ts` needed no change.
- `amountEUR` and `pricekEUR` differ only by the word before the letter. A letter there counts after a known word for an
  amount (about 60, `AMOUNT_WORDS`), after capitals (`EBITDAkEUR`), or where no word ends so (`rabattkSEK`).
- 24 more pairs of a code and a letter are ordinary words or short forms and are treated as `Mars` was: `allt`, `sekt`,
  `vest`, `chem`, `Bern`, `bron` and others (`PAIR_WORDS`). `SEKT` in capitals is a scale in any header.
- Both readers were compared over one list, over all 176 codes with letters on either side, and over 4,000 generated
  headers: no difference.
- Outside the tests: the old and the new reader over 781,250 generated headers, and no header that was a question became
  a plain amount. An English and a Swedish word list (425,000 words, alone and joined to `SEK`, `EUR`, `kr`) were read
  to find ordinary words that the rule would catch; they stayed in the scratch folder and nothing was copied.
- Headers of about 10,000 signs, built to be slow, take at most 80 ms.

Tests corrected: `packages/intake/test/header-scale.test.ts`, one line: `Price 1,000 SEK` and `Price 1'000 SEK` left the
list of headers that read as before, as the brief says. They stand in the new file as questions.

Exports changed: none.

Still read: (forms that are still a plain amount)
- a scale without a currency that may be something else: `Price 1000`, `Sales in M`, `Revenue (k)`, `K` (but `Sales in k`
  is a question)
- after `per` or a `/`, also when it may be a divisor: `SEK/1000`, `EUR/k`
- `MN` in capitals in a header that is not all capitals: `Sales MN`, and so `Belopp MN` too
- a mark apart from its currency and not in brackets: `USD revenue, k`, `k 2024 EUR`
- a letter glued to a number, `5M SEK` (it stands beside `Skärm 4K SEK`), and noughts that make another number, `Sales 24 000 SEK`
- a letter between an unknown word and a code: `zorgtEUR`
- `USD bil` (`bil` is a car in Swedish), `GUSD`, hundreds
- out of scope by the brief: other languages, a scale in a title or another row, currencies written as words

Figures: before and after are the same, line by line.
- rules only: all tables type 81.9 %, right 76.4 % (282 of 369); held-out right 75.1 % (103 of 137); fresh right 45.2 %
  (57 of 126), type 61.9 %
- ceiling: all tables type 100 %, right 99.7 % (368 of 369); held-out right 99.2 % (136 of 137); fresh with the stand-in
  100 % (126 of 126)
- wrong 0 % everywhere; KIMP2a 100 % (606 of 606)

Test findings: none.

Verify notes: before the full verify, one run of this step's tests beside typecheck, lint and check had 3 failures in
`packages/server/test/ai-eval/builder.test.ts`, the first a time-out of 5 s. The file passed alone (13 tests), in the
next run of the same command, and in the full verify. It has nothing to do with this step; the machine was busy.

Deviations:
- Read as a scale beyond the brief's list, in its spirit: trillions and `biljoner`; `mill`, `mil`, `tus`, `th` and `thou`
  at a code or sign; `10^3`, `10³`, `1e3` and `1k`; a mark in brackets where the header names a currency
  (`USD revenue (k)`); `Mkronor`.
- `BELOPP MN` (all capitals) is a question now; TIMPAS08D read it as plain.
- Rule 14: nothing was searched for as code; this is a small rule tied to the package's own reader.

Skipped: none.

For the chain session:
- Ordinary headers that are questions now and cost a look: `Plan B SEK`, `Pris 1000 g SEK`, `Konto 1000 SEK`,
  `Pris mil SEK`, `Sales TH (EUR)`, and a column called `MD` or `Mia`. The brief's rule or its list says so for most.
- `AMOUNT_WORDS` and the block as a whole stand twice, in the package and in the server, because nothing may be exported.
  One export from `@erp/intake` would remove the second copy.
- `open` still has no member for the reason; the header says it. A factor could be offered only if a plan can say a scale.
