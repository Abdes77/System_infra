# TADWS05 · Review

Five problems found and fixed in `packages/ads-text`; no security problem. No frozen contract file changed, nothing copied,
no dependency added.

## Found and changed

1. **Ordinary trade words were refused for good (serious).** `money_claim` and `guarantee` have `unlessProven: false`, so
   nothing can lift them, yet they held phrases such as "stop working", "without working", "live off", "make extra",
   "a fortune", "will double", "rico en", "deja de trabajar", "una fortuna", "sin falta", "pasarás", "prometida".
   "When your lights stop working, call us" and "Pan rico en fibra" were errors. These phrases are replaced by the longer
   ones that make the claim ("stop working forever", "into a fortune", "rico en semanas"). 12 near misses added to
   `claims.test.ts`.
2. **Real business names were refused with `symbols` (serious).** "Y.M.C.A. of Reno" broke the brief (a full stop of a name
   is no symbol); "Kids1st Dental" and "Just4Kids" were read as "f1owers". Initials with full stops are now left to
   `capitals`, which also lets those of an own brand pass. A digit is right between a small and a capital letter, and in an
   ordinal after three or more letters. "f1owers", "b3st", "B3ST", "f1st" and "f.r.e.e" stay refused, in a name too
   (the all-capital and "f1st" forms are tested in ad lines). Tests in `style.test.ts`.
3. **Claims that passed (medium).** I wrote about 95 bad lines of my own, as the builder asked. Added: "No.1", "Nº1",
   "widest" and 11 more superlatives, "most dependable" and its like, "promo", "cheap", "barato", "great deals",
   "beat any price", "or we fix it", "our guaranty", "trillions", "tenfold", "finance everyone", "crédito para todos" and
   others.
4. **"money–back" with a short dash passed (medium).** The matcher now takes U+2012 and U+2013 as "-". Test in
   `match.test.ts`.
5. **"f r e e" in small letters passed on platforms with a `symbols` rule (small).** It is refused now. "LGBT" and "OBGYN" are
   added to the acronyms.

Three `TADWS05 (review)` lines are in `docs/DECISIONS.md`.

## Checks

- `pnpm test packages/ads-text`: 9 files, 469 tests passed (438 before). Example set: `badPassed` 220 of 421, all of open
  codes; `goodRefused` 0 of 395; 15 good lines refused by open codes only, as before.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full `pnpm verify`, once, with the gate note's script on the final files: 1391 files passed, 26 skipped; 50907 tests passed,
  46 skipped; none failed. Proof `b6fbd573f991a4f63cad36418fdf82ce5575d052`.

Verify: exit 0 in 1673 s

- Read: all of the step's source, rules and tests, and the changes to `check.test.ts`, which are fair (the structural tests
  keep their structural codes only).
- Pages opened: Google's punctuation and capitals pages, TikTok's format page, LinkedIn's ads policy and the FTC guide. The
  quotes I compared are there. Not opened: the pages of Microsoft and Amazon, and Meta's page about names.
- Time: of 25 repeated patterns of 100,000 characters, most took under 150 ms. The slowest were emoji (222 to 268 ms) and "$"
  (237 to 254 ms). Time grew about in line with length. TADWS12 asks for 200 ms.

## Left as it is

- **Disguised words pass on Meta:** "guar@nteed", "G.U.A.R.A.N.T.E.E.D", "F R E E". Meta has no `symbols` or `capitals` rule,
  because no page of Meta was found that asks for one (a decision of the builder, within Q41.307). TADWS07 or the owner may
  want one all the same.
- **Bad lines that still pass:** "Work at home and get paid daily", "Your approval is certain", "Never pay for repairs again",
  "Nadie cocina como nosotros", "Resultados 100% seguros", "Trabaja desde casa y gana", "A couple of hours" and some
  others. A word list cannot be complete.
- **Good lines that are still refused and cannot be lifted:** "Double your closet space", "We always work on Sundays",
  "Gana más espacio en tu cocina". The same words also make the claim, and doubt is an error.
- "T5HO lamps" is refused as `symbols`.
- The Spanish words, mine included, were read by no native speaker.
