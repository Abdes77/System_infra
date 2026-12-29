STATUS: DONE

Verify: exit 0 in 1192 s

One full `pnpm verify`, first run, in the background: 1,616 test files passed and 26 skipped, 63,574 tests passed and 48 skipped.

## Readings

| KPI | Before | After |
| --- | --- | --- |
| KWS1 | missed: largest content 2.70 s (restaurant front page, 96 points) and 2.63 s (craftsman, 97 points) | met: 100 points, 1.65 s, 7,136 bytes with script 461 |
| KWS2 | 0 violations on 144 pages | the same; 12 parts, 29 variants |
| KWS3 | none | 10,000 documents, 0 exceptions, 0 intrusions |

"Before" for KWS1 is `quick.mjs` at the start of the step (one run a page), not the new command.

## The one repair in packages/site

Cause: on the simulated phone (412 px at 1.75) every full-width picture was taken as the 960 px file, 90 to 103 kB, and the first one shared the line with four to eight more. Lever 1 of the brief, `sizes`, was enough: on a phone it now says `66vw` instead of `100vw` (`SIZES` in `src/render/kit.tsx`).

- **What this costs:** `66vw` is less than the width at which the picture stands. The simulated phone gets 1.26 file pixels to a point instead of 2.5, so a photograph is a little softer there. Phones with a density of 2.6 to 3 take the 960 px file instead of 1,440 and keep at least 2.4.
- **Tried and not used:** `calc(100vw - 2rem)`, the true width, changed nothing (still the 960 px file). A preload of the first picture changed nothing. Lighter pictures (80 kB) gave 2.4 s, still a miss.
- **Test of the cause:** `packages/site/test/render/kit.test.tsx`, "a phone takes no more pixels than are seen", for `full`, `half` and `third`. The expected `sizes` in the test above it changed with the code.
- KWS3 and KWS2 needed no repair.

## Done when

1. `node tools/kpi/sites.mjs --only KWS1 --gate`, `--only KWS2 --gate`, `--only KWS3 --gate`: each exit 0. `node tools/kpi/sites.mjs --gate`, all three in turn: exit 0, one line a KPI. The readings are in `autobuild/kpi.json`; `docs/KPI_LOG.md` has two rows for each. I took out the row of one earlier trial run of KWS1 (same result, 1.65 s).
   - KWS1 pages: `/craftsman/` 100 points, 1.65 s, first picture 41.7 kB; `/craftsman/tjanster` 0.76 s; `/restaurant/` 1.58 s, 37.7 kB; `/restaurant/groups` 0.76 s; `/consultancy/` 0.76 s; `/consultancy/legal` 0.75 s; all 100 points. All 42 pages were weighed.
   - KWS3: 8,000 hostile documents, none refused; 2,000 broken ones; 9,837 pages read (the other documents have no page); 200 pages in Chromium. Pages by part: area 846, contact 833, cta 873, faq 914, gallery 863, hero 857, hours 886, legal 5,023, quotes 805, services 835, team 856, text 867. 68 to 76 s; memory stays at about 280 MB.
2. The gate can fail: `pnpm test packages/site tools/kpi/test/sites.test.ts tools/test/verify-no-browser.test.ts`: `Test Files 40 passed (40)`, `Tests 1279 passed (1279)`. Judged as misses: 94 points, 1,801 ms, 60,001 bytes, a script of 15,001 bytes, one intrusion, one exception, a hostile document refused, a part rendered 0 or 199 times. The reader finds a planted handler and address; the comparison finds a difference in seven pairs of trees; the reader of style sheets finds ten changed ones.
   - Also tried by hand: with a renderer that does not escape `<`, 50 documents gave 696 intrusions, from both the reader and Chromium.
3. Two runs of KWS3: the two lines are the same but for the seconds.
4. The repair has its test; readings before and after are above.
5. `pnpm test packages/site`: in the run of item 2. `pnpm install --frozen-lockfile`: exit 0.
6. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`. `ps` shows no Chromium. SIGINT during KWS1, KWS2 and KWS3: exit 130 each, and no Chromium a few seconds later.

## KWS2: what axe leaves undecided

1,153 elements, none a violation. I listed them all with a throwaway script and compared each with the same element in the other states.

| Kind | Count | Settled |
| --- | --- | --- |
| contrast, `bgOverlap` | 649 | Only with the menu open: text of the page that lies under the menu. Every one is decided, without a violation, on the same page with the menu closed. |
| contrast, `elmPartiallyObscuring` | 37 | 29 links of the open menu, which lies over the page; the `h2` of the hero `panel` (2 at 390 px, 2 with the menu open), whose words lie over an edge of the picture; and 4 texts of a page with the menu open, which are decided on the same page with it closed. The links and the `h2` have `text` on their own opaque `surface`, a pair `SITE_COLOR_PAIRS` holds to 4.5:1. |
| contrast, `elmPartiallyObscured` | 20 | Captions in the gallery strip, cut off by its edge until it is scrolled: `muted` on `page`, also held to 4.5:1. |
| `hidden-content` | 432 | The one of the two menus that the width hides; the other widths and the open menu show it. |
| `identical-links-same-purpose` | 15 | "Show on a map" of the restaurant and the craftsman: a link with one address and one purpose, seen in three states and each language. |

The detail of KWS2 now names the reasons of the undecided contrasts, so a new kind is seen.

## Findings

Finding for the keeper: `/craftsman/integritet`, the privacy page, gets 90 points, below the 95 of KWS1, in each of four runs. KWS1 as the brief defines it does not measure this page (front page and heaviest other page only), so the KPI is met without it. The cause is a layout shift of 0.207 when Manrope replaces the system font. It is the same cause as the finding of TWS7S09. A system font with fitted metrics (`size-adjust`, `ascent-override`) in `src/css.ts` would be the likely repair; I did not try it, because `packages/site/src` may change here only for a miss of a KPI. The other 17 pages in a default language had 100 points.

For the step that makes the picture files: KWS1 holds with files of 480 px at about 38 kB and of 960 px at about 100 kB.

## Files

- New: `tools/kpi/sites/kws1.mjs`, `tools/kpi/sites/kws3.mjs`.
- Changed: `tools/kpi/sites/lib.mjs` (`loadHostile`; `baseOf` and `show` of the server), `tools/kpi/sites/kws2.mjs`, `tools/kpi/test/sites.test.ts`, `packages/site/src/render/kit.tsx`, `packages/site/test/render/kit.test.tsx`, `docs/DECISIONS.md`.
- One line in a file other tracks edit: `package.json` (`htmlparser2`, `catalog:`), with `pnpm-lock.yaml`.
- Written by the command: `autobuild/kpi.json`, `docs/KPI_LOG.md`.
- `autobuild/state.json` was already changed when I began.

Existing code (rule 14): `lighthouse`, `htmlparser2` and `tsx`, installed and named by the brief; nothing searched, nothing copied.

Deviations:
- The two trees are compared by all attribute values, comments and nesting, not by elements, attribute names and addresses alone. An error in the console, a window that opens and a page that goes elsewhere count as intrusions too.
- A hostile document that is refused is recorded as a missed reading and not as "no reading", as the "Done when" item on the tests says.
- The "heaviest other page" goes by HTML, style sheet and script; pictures are not counted in it.
- `packages/site/test/render/kit.test.tsx` is outside the listed paths; it holds the test of the repair.

Skipped: none.
