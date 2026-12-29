STATUS: DONE

The six parts `area`, `cta`, `faq`, `gallery`, `quotes` and `team` are in `PARTS` (twelve parts, 29 variants), and the three example sites show every one of them.

Verify: exit 0 in 1018 s

One full run, on the final files. Test Files 1610 passed | 26 skipped (1636); Tests 63410 passed | 48 skipped (63458).

## Done when

- **`pnpm test packages/site`**: exit 0, 33 files, 1,106 tests passed, the unchanged conformance test over all twelve parts among them. New files `test/parts/{area,cta,faq,gallery,quotes,team}.test.tsx`: null members, one and most items, longest texts, both directions.
- **`test/examples.test.ts`**: every part and variant of `PARTS` is in the examples; `checkSite`, with the features and entitlements the entries of `PARTS` name, gives `ok` and none of `translation_missing`, `quotes_without_fact`, `front_page_missing`; one page has eight sections (the joiner's front page), each site has four pages or more with sections. `test/check/examples.test.ts` (unchanged) still gets no problem and no note.
- **No star or rating**: `test/examples.test.ts` renders every page of the examples in every language and finds no star, `rating`, `ratingValue` or `aggregateRating`.
- **`node tools/kpi/sites.mjs --only KWS2 --gate`**: exit 0. "KWS2: 0 violations on 144 pages; target met; 12 parts, 29 variants; incomplete 1153 (color-contrast 706, hidden-content 432, identical-links-same-purpose 15)". I did not go through the incomplete ones.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each.
- **Pictures**: all six new parts (every variant of every sample) looked at in `en` and `ar` at 390 px, and several example pages (not all of those shot). Corrected after looking:
  - `cta` `band`: in a light design both buttons looked the same; the second is now an outline on the band.
  - `quotes` `single`: the bar beside the large quote was bent by the card radius.
  - `gallery` `grid` (seen in the CSS before the pictures): two columns on a phone would have loaded files twice as wide as shown; now one column there.

Early reading:

```
craftsman home: 6.4 kB gzip: HTML 3.1 kB (sv), style sheet 3.3 kB
craftsman services: 5.5 kB gzip: HTML 2.2 kB (sv), style sheet 3.3 kB
craftsman about: 5.0 kB gzip: HTML 1.7 kB (sv), style sheet 3.3 kB
craftsman contact: 4.6 kB gzip: HTML 1.3 kB (sv), style sheet 3.3 kB
craftsman legal: 4.4 kB gzip: HTML 1.1 kB (sv), style sheet 3.3 kB
craftsman privacy: 5.0 kB gzip: HTML 1.7 kB (sv), style sheet 3.3 kB
restaurant home: 6.2 kB gzip: HTML 2.7 kB (ar), style sheet 3.4 kB
restaurant menu: 5.1 kB gzip: HTML 1.7 kB (ar), style sheet 3.4 kB
restaurant visit: 5.1 kB gzip: HTML 1.7 kB (ar), style sheet 3.4 kB
restaurant groups: 5.2 kB gzip: HTML 1.8 kB (ar), style sheet 3.4 kB
restaurant legal: 4.7 kB gzip: HTML 1.3 kB (ar), style sheet 3.4 kB
restaurant privacy: 5.5 kB gzip: HTML 2.0 kB (ar), style sheet 3.4 kB
consultancy home: 5.1 kB gzip: HTML 1.9 kB (sv), style sheet 3.2 kB
consultancy services: 4.5 kB gzip: HTML 1.3 kB (sv), style sheet 3.2 kB
consultancy approach: 4.6 kB gzip: HTML 1.4 kB (sv), style sheet 3.2 kB
consultancy team: 4.7 kB gzip: HTML 1.5 kB (sv), style sheet 3.2 kB
consultancy contact: 4.4 kB gzip: HTML 1.2 kB (sv), style sheet 3.2 kB
consultancy legal: 5.0 kB gzip: HTML 1.8 kB (sv), style sheet 3.2 kB
craftsman front page (sv): 97 points, largest content 2.63 s, first picture 90.6 kB
restaurant front page (ar): 96 points, largest content 2.70 s, first picture 102.6 kB
consultancy front page (en): 100 points, largest content 0.75 s, no picture
```

No page is over 45 kB (the largest is 6.4 kB), and both front pages with a picture are over 95 points. Both are over 1.6 s: craftsman 2.63 s (2.55 s before this step), restaurant 2.70 s (1.95 s before this step), one run each plus repeats in this step with the same result; the consultancy, without a picture, takes 0.76 s. Likely cause (not proven by an experiment): the first picture is about 90 to 100 kB on the simulated slow line. The restaurant's rise came with the longer front page, most likely its three new gallery pictures: Chromium loads `lazy` pictures far below the window on a slow line, so they take bandwidth from the first one.

## Deviations

- `src/parts/contact/index.tsx`: `isWebLink` is now exported, nothing else changed, so that `area` uses the same rule instead of a copy (builder rule 15).
- `gallery` `strip`: the focusable region is a `section` named from the catalog with the title of the part, because two landmarks of one name on a page are a fault. Two strips without a title would still share the name.
- `gallery` `grid`: one column on a phone (the kit's size `third` asks for a file as wide as the window).
- Decisions in `docs/DECISIONS.md` (four lines).

Files other tracks also edit: `src/parts/index.ts` and `src/examples/samples.ts` (one entry and one import a part), `locales/*.json` (`gallery.strip`, `gallery.stripNamed`), `docs/DECISIONS.md` (four lines at the end), `docs/KPI_LOG.md` (three rows) and `autobuild/kpi.json` (both written by the KWS2 command).

Existing code (rule 14): no search; the parts are specific to this product and use only the kit. Nothing was copied.

Skipped: none.
