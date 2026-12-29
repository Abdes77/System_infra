STATUS: DONE

`node tools/kpi/sites.mjs` reads KWS2 (axe), `node tools/kpi/sites/quick.mjs` gives the early reading of speed and weight, and `showcaseSite` shows every variant of every sample in three designs. `PARTS` is still empty, so there is no KWS2 reading yet: only the frame was measured with the product's own code, and the rest was tried with the test parts.

Verify: exit 0 in 1035 s

That is the first and only full run. Test Files 1597 passed | 26 skipped (1623); Tests 63163 passed | 48 skipped (63211).

## Done when

- **`node tools/kpi/sites.mjs --only KWS2 --frame`**: exit 0. "KWS2, a trial, nothing recorded: passed; 50 pages, each at 390 px, with the menu open and at 1,280 px; the frame alone; incomplete 231 (color-contrast 81, hidden-content 150); 24 s".
- **`node tools/kpi/sites.mjs --only KWS2 --gate`**: exit 1, "KWS2: no reading, nothing recorded: no part: `PARTS` of packages/site is empty". `sha256sum -c` over `autobuild/kpi.json` and `docs/KPI_LOG.md` says OK afterwards.
- **`node tools/kpi/sites/quick.mjs`**: exit 0 in about 12 s, 19 lines for the 19 pages of the three examples (2.3 to 2.6 kB gzip each) and a line for each front page: 100 points, largest content 0.75 s, no picture yet. These are frames, so the numbers say nothing about finished pages.
- **`pnpm test tools/kpi/test/sites.test.ts`**: 40 tests passed. Choosing files, an unknown id, gate and verdict, a trial; the judge of KWS2 (a violation of impact `minor`, a variant not visited in one state, in one direction or at all, a section left out, no part); also the server, the end on SIGINT and SIGTERM, and the reading of a Lighthouse result.
- **`showcaseSite` with the test parts**: `pnpm test packages/site/test/showcase.test.ts`, 12 tests passed: every variant of every sample, shown whole in `en` and `ar` in each of three designs that differ, and accepted by the check.
- **`pnpm install --frozen-lockfile`**: exit 0. `node tools/verify.mjs --only check`: exit 0, "pins ok: 96 catalog entries, 43 manifests", "licences ok: 861 packages".
- **`node tools/verify.mjs --only typecheck` and `--only lint`**: exit 0 each.
- **Nothing left running**: SIGINT after 1, 2 and 4 s of both commands gave exit 130, SIGTERM of `quick.mjs` exit 143, and an error in the middle of a scan exit 1. Afterwards no live Chromium was in the process list and no profile folder of the launcher in `/tmp`. What remains there is defunct entries that this machine's init does not collect.

## Tried by hand, not committed

KWS2 over the test parts instead of `PARTS`:

- Nine test parts: 13 violations, all `target-size`, all in the test part `reach` in `ar`: its telephone and e-mail links stand close together and are under 24 px high. The finding is right about that test part. It was left as it is, because nothing here measures the test parts.
- Twelve parts with three variants and two samples each (twelve copies of one test part with many fields): 128 pages in 91 s, 0 violations. The limit is 4 minutes; the time of the real parts is not known.
- A part without samples, a sample its schema refuses, and a heading in an unreadable colour: each failed and was named.
- Pictures of the shapes 1:2 to 5:2: 90 to 106 kB at 960 px and 35 to 41 kB at 480 px, 0.9 to 6.5 s to draw a shape, once a run. One Lighthouse run on a page with two pictures: 100 points, 1.73 s, first picture 91 kB.

## For the steps that build on this

- `incomplete` for `color-contrast` was not looked into; TWS7S10 settles it. `hidden-content` only ever reports `incomplete`, never a violation.
- KWS2 also runs `target-size`: a link that is not in a line of text needs 24 px or room around it.
- A picture is drawn with the shape its content claims, and any address of a picture is answered with the nearest of 480, 960, 1,440 and 1,920 px.

Existing code (rule 14): no search beyond the packages the brief names. Used: `@axe-core/playwright`, `lighthouse` 13.9.1 with the `chrome-launcher` it brings, `tsx`. The seeded noise is a few lines after Marsaglia's published xorshift; no file was copied.

Files outside "Owns" or shared with other tracks: `.env.example` (`KWS_STEP`), `docs/DECISIONS.md` (seven lines at the end), `packages/site/src/check/rules.ts` (`linksOf` is now exported, for the showcase), and those the brief names: `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `tools/checks/pins.mjs` (`lighthouse`, one entry each).

Deviations:
- "All rules" of axe is all but `color-contrast-enhanced` (7:1, level AAA, which the colours of a site do not promise) and the rules axe-core calls deprecated. The rules it has switched off or calls experimental do run.
- `showcaseSite` has, besides the pages of the brief, one with only the frame for each page a sample leads to. Without it such a link is plain text and its colours are never read.
- `showcaseSite` returns `{ doc, data, imageIds }`, because the parts need the values of their loaders.
- `reading: null` in the contract of a `kws<n>.mjs` means a trial that records nothing; the brief did not say how `--frame` tells the command.
- `quick.mjs` prints one line a page, in the language in which it is heaviest, and names that language.

Skipped: none.
