# TADWS02 · Review

No fault in the code, the rule files or the tests. The page map for TADWS05 to TADWS07 had wrong or
incomplete cells; they are corrected in `docs/research/advertising-text-rules.md`, the only file changed.

## Length rules, number by number

All pages of the 29 rules were opened again on 22 December 2026 (curl, WebFetch, or the machine's headless
Chromium, not signed in) and compared for characters, number of lines, advised length and way of counting.
Every number with `confirmed: true` is on its page. `meta.feed.business_name` is rightly `confirmed: false`:
the page about Page names states no length.

## Problems found and fixed (research file)

1. **Medium.** Four cells of "Which pages to cite" said "none found" although a page says it. Later steps
   would have written those rules with `confirmed: false` or a weaker page:
   - Google `price_unproven`: "Unavailable offers" (15937063) and "Dishonest pricing practices" (15938375).
     Added as G-offers and G-pricing; G-pricing also stands at `credit_terms_missing`.
   - Microsoft `guarantee`: the page on financial products, already listed as S-finance, says "Ads must not
     imply or promise guaranteed success."; S-health forbids "permanent or guaranteed results".
   - Microsoft `money_claim`: the same S-finance page forbids get-rich-quick and guaranteed returns.
2. **Medium.** Meta `platform_name` cited the rule on Page names and the one on third-party rights. Meta has a
   page about its own brands in ads ("Brand Usage In Ads"). Added as M-brand; M-marks taken out of that cell.
3. **Low.** Microsoft's ban on phone numbers stands in a folded part of its page, in a note for five markets.
   The row says so now; S-codes (code 8155) is cited beside it.
4. **Low.** S-health added at Microsoft `superlative_unproven`; the notes on how `curl` fares with Meta and
   ftc.gov corrected (403 or 404; status 400 or an empty page).

## Checked, no change

- Quotes: a script looked for every quote of the research file in the text of its page. Those it did not find
  were read by hand: the FTC pages through WebFetch, the TikTok identity page, the folded Microsoft note.
  "reasonable basis" on the FTC page was not shown word for word by WebFetch; it gave "The law requires that
  advertisers have proof before the ad runs", the same meaning.
- `lengthRules`: order, second rule after the main one, empty for Amazon and wrong pairs, a new list for each
  call. No limit stands in TypeScript. The test states each number, so a changed file fails it.
- Every member of `TextIssueCode` has a row. Nothing copied beyond short quotes; no row in `THIRD_PARTY.md` due.
- Judgement calls kept, each with its DECISIONS line: the two short headline rules of Google are guidance on
  its pages, yet a breach is the error `too_few`; LinkedIn's name has 100; Meta's primary text has 1,024.

No frozen contract file was changed by the step.

## Commands

- `pnpm test packages/ads-text`: 3 files, 96 tests passed.
- `node tools/verify.mjs --only check`: exit 0.
- Full `pnpm verify` not run again, as the gate note allows when only `docs/research/**` changes. The tree hash
  is still `699cc5334db4dc95bbba44b219886b082de8ce4b`, the one of the builder's proof.
