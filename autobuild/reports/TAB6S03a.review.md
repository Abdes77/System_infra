# Review of TAB6S03a

Eight problems found and fixed in `packages/server/src/experiments/kinds/text-rules.ts`, each with cases in `packages/server/test/experiments/text-rules.test.ts` ("further texts"). No existing case was changed; the 72 texts and 14 word lists pass unchanged.

Wordings that got past the check:

1. **High, prices.** Allowed before: `49 US dollars`, `49 Swedish kronor`, `3 million euros`, `49 US$`, `49 (EUR)`, `EUR: 49`, `$: 49`, `49/€`, `49 – €`, `49,– €`, `49:–`. Now `text_money`. The wider marks between number and currency hold for signs and codes only, and not for the codes that are English words (`Step 2: TRY it` stays allowed).
2. **High, telephone numbers written as times with colons.** `08:00 12:34 56` and `0701 23:45 67` were allowed, although docs/DECISIONS.md says a time beside further digits stays part of the number: the colon was no separator, so only times with dots were caught. Fixed.
3. **Medium, other separators.** `0800:123:4567`, `0800|123|4567`, `0800,123,4567`, `[0800] [123] [4567]` and the like are now `text_phone`; `1,000,000` stays allowed, also as a range.
4. **Medium, disguised digits.** Digits with a ring or line laid over them (U+20E3, U+0332) and digits in black circles (U+2776 and others) passed as prices and telephone numbers. The folded text now takes the first off and reads the second as digits.
5. **Low, two invisible characters** (U+1D159, U+16FE4) are now `text_characters`.

Harmless sentences that were refused:

6. **Medium, dates and times.** `30.12.2026-31.12.2026` and `2026-12-01/2026-12-30` were `text_phone`, against the rule (real dates are taken out first). Dates now go first, then times, so a time after a date passes too.
7. **Low.** `Note:: ...` was `text_link`: `e::` inside the word was read as an IPv6 address. An address must now stand as a word of its own.

Speed:

8. **Low.** The punycode expression grew with the square of the text (`xn--xn--...`, about 80 ms at 16 KB). Bounded to the length of a label.

Checked without a finding: `faults` cannot be empty while `marksOf` differs; reading of the content (getters, proxies, `__proto__`, size), `ref`, `builtIn` and `proposal:` for both acts, a foreign group, `speaks`, `builtInSum`, the word runs, `TEXT_LIMITS` against `checkFacts`, exports, no kind registered, `linkifyjs` (MIT) in catalog, lock file and pins. The two files the builder changed outside "Owns" (`tools/checks/pins.mjs`, `kinds.test.ts`) only gained entries. No file copied from elsewhere, no frozen contract file changed.

Left as they are, because the settled rule says so or names a closed list:

- Allowed: `Call 2012 10.30` (a time after a year), `1-800-FLOWERS`, `49 usd` in small letters, `bucks`, `pence`, `Rs.`, currency words in Arabic or other languages (`49 دولار`), `example [dot] com`, a currency word with a letter of another script in it. The Arabic currency words matter most once texts in Arabic are proposed; the list in the rule is English and Scandinavian.
- Refused: `Years 2024-2026`, `1 000 000 users`, `12/30/2026` (seven digits or more with the usual separators), an emoji with a variation selector or joiner, `In 3 ALL plans`.

Two lines added to docs/DECISIONS.md under the track's section.

Commands after the last change:

- `pnpm test` on `text-rules.test.ts`, `text-cases` and `kinds.test.ts`: 4 files passed.
- `node autobuild/steps/tab6-checks.mjs phases`: lint, typecheck and check exit 0.
- `pnpm check:licences`: exit 0, 902 packages (run before a last edit that removed one slow case, added in this review, from the test file).
- The full `pnpm verify` was **not** run again: TAB6-common.md says a reviewer runs the step's own commands and the phases, and the next step's verify covers the change. The `Verify:` line of the builder's report is for the code before this review.
