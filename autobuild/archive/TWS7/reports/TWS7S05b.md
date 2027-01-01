STATUS: DONE

The parts `hours` and `legal` are in `PARTS` (six parts now), `hours` and `contact` show newer values from `profile.current`, and `checkSite` accepts the three example sites with no problem and no note.

Verify: exit 0 in 991 s

First and only full run, on the final files. Test Files 1604 passed | 26 skipped (1630); Tests 63327 passed | 48 skipped (63375).

## Done when

- **`pnpm test packages/site`**: exit 0, 27 files, 1,023 tests passed. The conformance test runs over the six parts and was not changed.
- **`checkSite` accepts the three examples**: `test/check/examples.test.ts` expects `{ ok: true, doc, notes: [] }`, so `translation_missing` is not among the notes either.
- **`hours`**: `test/parts/hours.test.tsx` has closed days, three periods, `24:00`, refused overlap, backward and unordered periods (the check names the day), and joined days over the end of the week (all 128 weeks of open and closed days). Newer, partly newer, foreign and broken data: there and in `test/parts/contact.test.tsx`.
- **Legal details and privacy text**: `test/parts/legal.test.tsx`. Eleven hostile texts (`{companyName}`, `$&`, `<b>` among them) in every detail, in three languages: each shown once in `imprint` and in `privacy`, as text, with the same elements as harmless ones. In `full` a detail stands once in each half. Empty details leave no line. The paragraphs have the same keys, placeholders and article numbers in the three languages.
- **`node tools/kpi/sites.mjs --only KWS2 --gate`**: exit 0. "KWS2: 0 violations on 108 pages; target met; 6 parts, 16 variants; incomplete 610 (color-contrast 286, hidden-content 324); 60 s". I did not go through the incomplete ones (TWS7S10 settles them).
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each. The first run of `check` failed: dependency-cruiser cannot parse a variable called `of` in my test. I renamed it.
- **Pictures**: looked at `hours` (both variants) in `en` and `ar` at 390 px; `legal` in `imprint`, `privacy` and `full` in `en` (examples) and `ar` (showcase, examples) at 390 px; three example pages at 1,280 px. By script, with the longest texts at 320, 390, 800 and 1,280 px, no page is wider than its window. Corrected after looking:
  - Arabic periods broke into two lines in the panel of `compact`; the column of the days is now narrower. At 320 px in the airy design they still wrap.
  - The craftsman's contact page and the restaurant's address page had hours but no contact details; both now have a `contact` section.

Beyond the brief: a throwaway test (removed) rendered 500 hostile and 500 broken sites made of the six real parts and found no intrusion, no refused hostile site and no exception. The kept hostile suite uses the test parts only.

Early reading:

```
craftsman home: 4.9 kB gzip: HTML 2.3 kB (sv), style sheet 2.6 kB
craftsman services: 4.5 kB gzip: HTML 1.8 kB (sv), style sheet 2.6 kB
craftsman about: 3.4 kB gzip: HTML 0.8 kB (sv), style sheet 2.6 kB
craftsman contact: 3.9 kB gzip: HTML 1.3 kB (sv), style sheet 2.6 kB
craftsman legal: 3.7 kB gzip: HTML 1.1 kB (sv), style sheet 2.6 kB
craftsman privacy: 4.3 kB gzip: HTML 1.7 kB (sv), style sheet 2.6 kB
restaurant home: 5.0 kB gzip: HTML 2.3 kB (ar), style sheet 2.7 kB
restaurant menu: 4.4 kB gzip: HTML 1.7 kB (ar), style sheet 2.7 kB
restaurant visit: 4.2 kB gzip: HTML 1.5 kB (ar), style sheet 2.7 kB
restaurant groups: 3.7 kB gzip: HTML 1.0 kB (ar), style sheet 2.7 kB
restaurant legal: 4.0 kB gzip: HTML 1.3 kB (ar), style sheet 2.7 kB
restaurant privacy: 4.8 kB gzip: HTML 2.0 kB (ar), style sheet 2.7 kB
consultancy home: 4.4 kB gzip: HTML 1.9 kB (sv), style sheet 2.6 kB
consultancy services: 3.4 kB gzip: HTML 0.8 kB (sv), style sheet 2.6 kB
consultancy approach: 3.9 kB gzip: HTML 1.4 kB (sv), style sheet 2.6 kB
consultancy team: 3.4 kB gzip: HTML 0.8 kB (sv), style sheet 2.6 kB
consultancy contact: 3.4 kB gzip: HTML 0.8 kB (sv), style sheet 2.6 kB
consultancy legal: 4.3 kB gzip: HTML 1.8 kB (sv), style sheet 2.6 kB
craftsman front page (sv): 97 points, largest content 2.55 s, first picture 90.6 kB
restaurant front page (ar): 99 points, largest content 1.95 s, first picture 102.6 kB
consultancy front page (en): 100 points, largest content 0.76 s, no picture
```

The 1.8 s is already missed on the two front pages with a first picture (2.55 s and 1.95 s, one run each; the craftsman's was 2.55 s in TWS7S05a too), while the page without a picture takes 0.76 s; 95 points and 60 kB are not in danger.

## Deviations

- `src/render/kit.tsx` and `src/text.ts` (not under "Owns"): `CatalogText` takes elements as values, so that a catalog text can hold a link, a `time` or a `bdi`; `PLACEHOLDER` is exported inside the package for it. Tests in `test/render/kit.test.tsx`.
- `test/examples.test.ts` (not under "Owns"): it wanted a page `legal` and a page `privacy` in every footer. The consultancy now has both on one page (`full`), so the test asks that every page with a `legal` section is in the footer and that the site has either `full`, or `imprint` and `privacy` on two pages.
- An entry of `PRIVACY_TOPICS` has `paragraphs` besides `key` and `when`: the catalog test wants every key written out in the code.
- The examples' privacy pages promised in their description to say how long data is kept. The text does not say it, so the descriptions were changed.
- New test helper `test/parts/page-with.ts`, because `show` of the frozen `test/support` takes neither data nor legal details.

Finding for the keeper: `contact` keeps the document's map link beside a newer address, so the link can lead to the old place. `profile.current` has no map, and the brief replaces values only. The step that builds the loader (TWS1, TWS4) should propose a page change when the address changes. In `docs/DECISIONS.md`.

Files other tracks also edit: `src/parts/index.ts` and `src/examples/samples.ts` (one entry and one import a part), `locales/*.json`, `docs/HOWTO.md` (one paragraph under point 7), `docs/DECISIONS.md` (seven lines at the end), `docs/KPI_LOG.md` and `autobuild/kpi.json` (written by the KWS2 command).

Existing code (rule 14): no search; the parts are specific to this product and use only what the package has. Nothing was copied.

Skipped: none.
