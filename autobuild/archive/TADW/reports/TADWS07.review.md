# TADWS07 review · Facts and brands; the checker complete

The step does what the brief asks. Five gaps in the checker and one broken table were found and fixed. No frozen contract file
changed, no example's expectation changed, nothing was copied and no dependency was added.

## Problems found and changed

1. **A name with "™" or "℠" behind it was not seen (serious).** The matcher's NFKC makes the letters "tm" of "™", so with
   `otherBrands: ['Nike']` the line "Nike™" passed, as did "Google™" (`platform_name`) and "Best™" (`superlative_unproven`), and an
   own brand with its mark was not lifted. `src/match.ts` now keeps both as signs. The matcher is older than this step; the
   fault breaks this step's `other_brand`.
2. **Another brand in its common other spelling passed (medium).** "Corner Fit" for "Corner-Fit", "Barnabys" for "Barnaby's". Both
   are found now (`src/facts.ts`). "A's" and "L'A" are not turned into the words "as" and "la". Own brands and proven claims
   stay word for word.
3. **Phone numbers that passed when proven, in a brand or in `businessName` (medium).** "$2125550142" and "2,125,550,142" were taken
   as amounts; "1800FLOWERS", "1800-FLOWERS" and "(800)FLOWERS" were not known. All are `phone_in_text` now (`src/contacts.ts`). "$1250000",
   "$1,250,000,000", "1855-Victorian" and "1 800 clientes" stay free of it.
4. **A proven "from $49" allowed "from $49 monthly" (medium),** though "from $49 a month" was refused. "monthly", "weekly", "annual" and
   the Spanish words are part of the figure now (`src/data/figures.json`).
5. **"example.com.y" passed as no address (minor):** only the last part was looked at. Every part behind the first is now.
6. **Research file (minor):** a blank line cut the two `style.name.*` rows of this step off their table. Removed.

Each behavioural fix has cases in `test/facts.test.ts` or `test/match.test.ts`; four `TADWS07 (review)` lines are in `docs/DECISIONS.md`.

## Left as it is, for TADWS12

- Still pass: "212x555x0142" and "212 and 555 and 0142" when proven or in a name; "800-flowers" in small letters without the 1; seven
  digits behind "$" or "Lic" in a name; brands written together or in the plural ("CocaCola", "Norvales"); the figure "Ⅷ" on Meta.
- Speed: most lines of 100,000 characters take about 0.1 to 0.28 s here, and one of only "½" about 0.45 s. The time grows in
  step with the length, but TADWS12's target is 0.2 s.

## Checked

- The diff against the brief and Q41.307, Q41.309, Q41.310; about 200 lines of my own for figures, lifting, phone numbers,
  addresses, names, credit and brands; about 45 repeated patterns of 100,000 characters.
- The quotes for `phone_in_text` (Google, Microsoft), the Google business name and the URL field: read again, they are on their pages.
- `pnpm test packages/ads-text`: 12 files, 918 tests passed; `badPassed` 0 of 499, `openCodes` `[]`, `goodRefused` 14 of 417 (3.4 %).
  `generated.test.ts` alone: 2.9 s with start-up, no raised timeout.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full run with the script of the gate note, once, on the final files:

Verify: exit 0 in 1681 s

`Test Files 1414 passed | 26 skipped (1440)`, `Tests 51659 passed | 46 skipped (51705)`, no failed test;
`proof fac60d4cdc32938b28fbc14513107d519485fdf8`, with `facts.test.ts` passed in it (163 tests).
