# TADWS12 · Review

I made my own attacks before reading the builder's list: about 330 lines, names, paths and line pairs, 30,000 random texts,
and about 125 shapes of 100,000 characters. I also compared the old and the new checker on about 34,000 English lines of our documents
and package READMEs, and on 3,500 Spanish ones. The random texts gave no exception and no offset outside a line or inside a
surrogate pair. The step holds up; the problems below were found and fixed, each with a test unless it says otherwise.

## Found and changed

| # | Severity | Problem | Change |
| --- | --- | --- | --- |
| 1 | High | `repair.ts` took "Call us today, book online or send us a message" for a copy of the prompt, because the prompt quotes these very words as the ones to write. A good text was refused and cost a repair | what the prompt quotes no longer counts; `write.test.ts` |
| 2 | High | another firm in two paths ("rapid", "rooter", shown side by side) or over two lines ("Nor-", "vale") passed | `splitWord` in `check.ts` looks for other brands too; `hardening.test.ts` |
| 3 | Medium | "It's even better" and "That's even easier" were `number_unproven` ("s even" read as "seven"); the old checker passed them | the ending behind an apostrophe begins no word; `readings.ts` |
| 4 | Medium | other good lines newly refused: "Crews who re-roof" (`shocking`), "Homes in comparable areas", "Mark down the date", "Comer mejor es fácil", "How a gas fire works" | pairs added to `notApart` |
| 5 | Medium | two good headlines in a row were refused where a list has their words as one: "Worth your money", "Back roads and barns" | new list `notAcross`, for the seam of two lines only |
| 6 | Medium | the other brand "H&M" was not found as "H & M", nor "Coca-Cola" as "Coca-Colas" | spellings in `facts.ts` |
| 7 | Medium | letters for digits passed on Meta: "SO% off", "Only $SO", "lO years"; so did "🔟 years" | figures of such letters; "🔟" is read as "ten" |
| 8 | Medium | a proven or own "1st" lifted "the 1st in Mesa", though "#1" lifts nothing; a proven "from $49" allowed "from $49 M", "refund" and "credit" | `facts.ts`, `figures.json` |
| 9 | Medium | "example dot shop", "dot online", "dot site" and the like passed, in names too | more spoken domains; "Polka dot shop" still passes |
| 10 | Low | "🈚", "㊙" (words of another script in a frame) passed on Meta; "number uno" passed everywhere | `symbols`; a word in the list |
| 11 | Low | 100,000 characters of "㍿" took 205 ms and of "🆓" 181 ms, alone | "㍿" stays one character, at most 10,000 pictures of a line are read as words. "🆓" is now the slowest shape measured, at 176 ms before that cap; it was not timed alone again, but both shapes are now in the 200 ms test, which passes |
| 12 | Low | `boundedInput` joined two words at a lone carriage return and broke joined emoji ("👩‍🔧"), against its own comment | `input.ts`, `input.test.ts` |

No test, limit or expectation was loosened. `docs/DECISIONS.md` has four new `- TADWS12: (review)` lines, and one row of
`docs/research/advertising-text-rules.md` names framed words. The KPI command added its line to `docs/KPI_LOG.md`.

## Still open

All low unless marked; none is in the builder's `Open:` list, whose entries I agree with.

- Claims in another language in Latin letters pass ("kostenlos", "gratuit"): the checker knows English and Spanish only.
- A word over three lines ("Gua", "ran", "teed") passes, and so does an address over two lines ("tarnwell", "com").
- "dot" with a rare ending passes ("dot pizza"), as do "since mcmxcviii", "No.l", "phree", "bezt", and "🏆" or "✅" on Meta.
- A copy of the prompt in pieces of six words or fewer passes, and now also one that is mostly its quoted examples.
- Some rare ordinary phrases are refused in doubt: "Superior work boots", "Our snap peas", "In Congress Park".
- 2,000 headlines of 50 characters full of "🆓" take up to 192 ms; 50,000 headlines of two letters take about 360 ms (960 ms
  before this step). No platform takes more than 15 headlines, and such a text is refused.

## Checked

- `pnpm test packages/ads-text packages/server/test/ai packages/server/test/ai-eval`: exit 0, 34 files, 1,980 tests. Example set:
  `badPassed` 0 of 499, `openCodes` `[]`, `goodRefused` 14 of 417 (3.4 %, as before).
- `node tools/kpi/ads-text.mjs --gate`: exit 0, KAD9a 100 %, KAD9b 96.67 % (58 of 60, unchanged), KAD9c 0 of 167, 121 of 121 cases.
  It ran before change 1; the evaluation cases ran again after it, in the tests above and in the full run.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The script of the gate note, once, on the final files: proof `b077245b73fd961c28f0416e3a69f3c92e223230`, no failed test,
  1,518 files and 59,211 tests passed (26 files and 48 tests skipped), `hardening.test.ts` passed in it.

Verify: exit 0 in 1501 s

- Report and brief: 58 attacks listed, `Open:` present with severities, only new cases added apart from one corrected note, no file
  under "Do not change" touched, no migration, procedure, job or screen.
- No frozen contract file changed. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row. No secret in the diff.
