# Review of TLFKS01b

No exported name or signature changed.

## Found and fixed

1. **Medium, `src/internal/domain.ts`, `src/data/shared-hosts.json`:** `sameOwnDomain` was true for two different firms' pages on a regional or service host of a social network or Google (`se.linkedin.com/company/a` and `/b`, `sv-se.facebook.com`, `docs.google.com`, `maps.app.goo.gl`). The list held only three such hosts. Now no host under a domain of the groups `social` and `linkPages` belongs to anybody, because there only the path names the owner. `google.com` moved to `linkPages`. This is stricter than the letter of the brief, in the spirit of "nobody owns `facebook.com`"; each example of the brief still holds.
2. **Medium, `shared-hosts.json`:** Strikingly's customer sites stand on `mystrikingly.com`, which was missing, so two of them counted as one owner. Added, with `threads.com`, `goo.gl`, `g.page`, `e-monsite.com`, `pagesperso-orange.fr` and the national eBay and Amazon domains of the finder's countries (eBay: GB, IE, CA, FR; Amazon: GB, IE, CA, FR, SE). These come from general knowledge; the sites were not opened.
3. **Low, `src/internal/words.ts`:** `foldText` left quotes that only NFKC brings out (full-width backtick, `ŉ`, triple prime), so folding twice gave another text than folding once. They are now made plain after NFKC too. A run over every Unicode code point between two letters finds none that changes on a second fold (before: 5).

Each fix has cases in `test/internal-run.ts`, run in both environments.

## Checked, no change needed

- Hashes: all vectors, UTF-8 bytes, padding, 53 bits.
- `canonicalJson`: key order, refused values, holes, cycles, repeated values.
- `registeredDomainOf`: about 40 odd addresses (backslash, user name, tab, percent and full-width spellings, numeric IP addresses) compared with the WHATWG `URL` parser; no case named another host's domain.
- `findPhrases`, `phraseList`, languages, `dayNumber`; `mulberry32` equals the one in `packages/tax/test/calc-generate.ts`.
- The uses the later briefs name (TLFKS03, 04a, 05, 12b, 13) fit the signatures.
- No frozen contract file changed, no file copied, no stub, no test weakened.

Left as it is: `wordsOf` splits a word at a soft hyphen or zero-width space (`un<U+200B>subscribe` gives two words). The brief defines words so; a later step that must catch hidden spellings has to refuse those signs itself.

## Commands

- `node packages/finder/test/gate.mjs purity surface internal internal.node` -> `gate ok`, exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` -> exit 0 each

`pnpm verify` and `pnpm test:e2e` were not run, as the track's rules say.

Decisions:
- TLFKS01b: (review) under the social networks and link pages of `shared-hosts.json`, Google included, no host belongs to anybody: `sameOwnDomain` is false for `se.linkedin.com` or `docs.google.com` with itself, since only the path names the owner there. A host under a site builder or shop service still has an owner.
