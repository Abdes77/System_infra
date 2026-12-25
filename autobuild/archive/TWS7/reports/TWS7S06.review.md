Problems found and fixed (all minor; none crosses a boundary of security or tenants):

1. **Low, text in one language only.** In the consultancy, `who` of the quote was the English phrase "Facilities manager, a primary school". `who` is one string for all languages, so the Swedish page showed unmarked English; the brief wants all texts in all languages. It is now part of `source`, in both languages, with `who: null`. For the same reason "Johan och Amir" in the craftsman is now "Johan & Amir". No test sees this kind of fault: a plain field has no language.
2. **Low, quotes without their fact.** The restaurant's section `quotes` named only the guest book, but its second quote comes from a card, under the title "From our guest book". It now also names the fact `quote-card-2026`, and the title is "What our guests wrote" in all three languages.
3. **Low, the example contradicted itself.** The craftsman says "four joiners" twice, and the team had three people. A fourth was added (no picture).
4. **Low, `quotes` with a text without words** (`{}` or blanks pass the schema; the renderer does not rely on the check): the part showed an empty `blockquote` with a person's name under it. Such a quote is left out, `single` enlarges the first one that has words, and without any there is no list. Test added.
5. **Low, `faq` with an empty question or answer**: `folded` offered a question that opened nothing, and an item with neither left a line. Now only an item with both folds, and one with neither is left out. Test added. When every item is blank, an empty `div` still remains; left as it is.
6. **Low, `cta` with an action without words** left an empty row with its distance. It has the rule of `hero` now (`.actions:empty`). Test added.

Checked and found right:

- The six schemas, variants and limits against the table of the brief; `feature`, `entitlement`, `script`, `data`.
- `area` shows only an `https:` map; telephone and e-mail of `team` go through the kit's `Link`; no part looks a value up by a key from the document in a plain object.
- `gallery` `strip` in Chromium: it takes the focus and the arrow keys scroll it to its end, in `sv`, `en` and `ar` (from right to left it goes the other way).
- Pictures: all new variants at 390 px (`en` in one design, `ar` in two), and about half of the example pages with new parts at 1,280 px. No example page with a new part is wider than its window at 320, 390 or 1,280 px.
- Tests: none weakened, `test/support/**` and `conformance.test.ts` unchanged. No frozen contract file changed, nothing copied, no new dependency. The one change to a part of an earlier step (`isWebLink` exported) is in the step's report.

Left as it is:

- Two strips without a title on one page have the same name (already in `docs/DECISIONS.md`).
- The front pages of the craftsman (2.63 s) and the restaurant (2.70 s) are over 1.6 s; the step's report names them, and the brief judges nothing here. My run gave the same numbers.
- The 1,153 "incomplete" results of axe were not gone through, by the step or by me.

Commands run after the fixes:

- `pnpm test packages/site`: 33 files, 1,111 tests passed.
- `pnpm exec biome check packages/site`: no error.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node tools/kpi/sites.mjs --only KWS2 --gate`: exit 0, 0 violations on 144 pages, 12 parts, 29 variants. Its row in `docs/KPI_LOG.md` and its change in `autobuild/kpi.json` were taken out again, because they repeat the step's own.
- `node tools/kpi/sites/quick.mjs`: largest page 6.4 kB; 97, 96 and 100 points.

Not run: the full `pnpm verify`. The brief leaves it out for a reviewer who changes nothing outside `packages/site`, which holds here.
