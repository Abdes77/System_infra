STATUS: DONE

The four parts `hero`, `text`, `services` and `contact` are in `PARTS`, the three example sites use all 11 variants, and `docs/HOWTO.md` says how to make a fifth.

Verify: exit 0 in 1049 s

First and only full run (over 1,000 s, every test passed). Test Files 1601 passed | 26 skipped (1627); Tests 63245 passed | 48 skipped (63293).

## Done when

- **`pnpm test packages/site`**: exit 0, 24 files, 941 tests passed. The conformance test runs over the four parts and was not changed. `test/parts/{contact,hero,services,text}.test.tsx` each prove null members, the layout without a picture, the longest texts and both directions; `contact` also that a map that is no `https:` address is not shown.
- **`node tools/kpi/sites.mjs --only KWS2 --gate`**: exit 0. "KWS2: 0 violations on 98 pages; target met; 4 parts, 11 variants; incomplete 473 (color-contrast 179, hidden-content 294); 53 s". The 179 are places axe could not judge by itself; I did not go through them (TWS7S10 settles `incomplete`).
- **Pictures**: taken into `.tmp/pics/` with the server of `sites/lib.mjs`. I looked at the front pages of the three examples at 390 and 1,280 px in their first language, at their second pages, and at every variant in `ar` at both widths, with the three designs spread over the parts (not every part in every design). Corrected after looking:
  - `panel` of `hero`: its action ended 726 to 793 px down a phone of 844 px. The picture is now lower and the section starts higher: 644 to 712 px.
  - Arabic headings of two lines touched each other: line height 1.45 on pages from right to left.
  - `contact`, variant `cards`, with one way to reach the company: the single card was as wide as the page, now as wide as one of three.
  - By script, with the longest texts in both directions at 320, 390, 800 and 1,280 px: nothing leaves the window.
- **`docs/HOWTO.md`, "Add a part to the sites"**: written. Every name in it exists except `client.ts` of a part, which the section marks as coming with TWS7S09. No fifth part was made to try it.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each.

Size: the CSS of the four parts is 5.0 kB, the whole style sheet of an example 9.6 to 10.1 kB before gzip (2.3 to 2.5 kB after). Early reading of speed (`quick.mjs`, one run, not a gate): 97, 99 and 100 points; the largest content of the craftsman's front page came after 2.55 s, which the steps that measure speed should watch.

## Deviations

- `src/render/kit.tsx` (not under "Owns"): one more size of pictures, `thumb`. With `third` a phone would load a file of 1,440 px for a picture 96 px wide.
- `src/css.ts` (not under "Owns"): one rule, the line height of headings on pages from right to left.
- `test/render/css.test.ts`: the test "is followed by the CSS of the parts" took the style sheet of the product for the base alone, which was true only while `PARTS` was empty. It now builds the base without parts and also compares the product's sheet with base plus parts. New there: every selector of a part starts with `.part-<key>`.
- `test/examples.test.ts`: new cases (every variant is in an example, all section texts in all languages, `imageIds` is what the site shows). New helper `test/support/part-page.ts`.
- The second action of `hero` is called `secondAction`. The link of a service is its name, because the content has no label for one. Both are in `docs/DECISIONS.md`.
- The examples' `contact` and similar pages still have only a title: the brief asks for the front page and one more. Links to them work.

Files other tracks also edit: `docs/HOWTO.md` (one section at the end), `docs/DECISIONS.md` (four lines at the end), `docs/KPI_LOG.md` and `autobuild/kpi.json` (written by the KWS2 command; two rows in the log, one a run).

Existing code (rule 14): no search; the parts are specific to this product and use only what the package has. Nothing was copied.

Skipped: none.
