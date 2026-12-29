# TWS7S10: review

One problem found and fixed. No frozen contract file was changed by the step or by this review.

## Found and fixed

1. **Medium, correctness: the repair of KWS1 enlarged pictures in small windows** (`packages/site/src/render/kit.tsx`, `SIZES`). `66vw` held for every window under 48rem, not only for phones. On a screen with one pixel to a point, a window of about 510 to 727 px took the file of 480 px for a wider place. Seen in Chromium on the front pages of the craftsman and the restaurant: 480 px for 508, 608 and 688 px (windows of 540, 640 and 720 px).
   - Change: `(min-width: 30rem) 100vw` stands before `66vw` in `full`, `half` and `third`. The same windows now take the file of 960 px; a phone held upright takes what it took before.
   - Test: `packages/site/test/render/kit.test.tsx` now reads the whole of `sizes`, and holds that in each window of 320 to 767 px, at one pixel to a point, the file is at least as wide as its place. The expected `sizes` in the test above it changed with the code.
   - A line in `docs/DECISIONS.md`.

## Noted, not changed

- **Low: the cost of `66vw` is wider than the step's report says.** It names the simulated phone and phones of density 2.6 to 3. In Chromium a phone of 360 px at density 2 also takes 480 px instead of 960 (1.46 file pixels to a point instead of 2.9); one of 375 px at 2 still takes 960. It is the first lever of the brief, so it stays.
- **Low: the privacy page of the craftsman (90 points, by the step's report)** is outside what the brief makes KWS1 measure. The step reports it as a finding; I did not measure it again.
- The step's report says `docs/KPI_LOG.md` has two rows for each KPI. There were three when I began; my runs added one for KWS1, one for KWS2 and two for KWS3.

## Read

- `kws1.mjs`, `kws3.mjs`, the changes to `lib.mjs` and `kws2.mjs`, the tests, `hostile.ts` and `read-page.ts`.
- KWS1: median of five, worst page, every page weighed, no reading without a score or a largest content.
- KWS3: refused documents are rendered too; hostile data and the twin are used; a refusal, a rare part or a missing browser page is a miss; planted intrusions must be seen by both parsers before anything counts.
- `htmlparser2` is one line in the root `devDependencies`; nothing was copied, so `THIRD_PARTY.md` needs no row.

## Run after the fix

- `node tools/kpi/sites.mjs --gate`: exit 0. KWS1 100 points, 1.65 s, 7,148 bytes with script 461; KWS2 0 violations on 144 pages, 12 parts, 29 variants; KWS3 10,000 documents, 0 exceptions, 0 intrusions.
- KWS3 alone, before the fix: the same counts, for each part too.
- SIGINT 15 s into KWS3: exit 130, no Chromium left.
- `pnpm test packages/site tools/kpi/test/sites.test.ts tools/test/verify-no-browser.test.ts`: 40 files, 1,279 tests passed.
- `pnpm --filter @erp/site typecheck`, `pnpm install --frozen-lockfile`, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: all ok.
- Not run: the full `pnpm verify`. The brief asks it of a reviewer only for changes outside `packages/site`; mine there are the line in `docs/DECISIONS.md` and what the KPI command writes.
- Not repeated: the step's hand trial with a renderer that does not escape, and its settling of the KWS2 undecided elements one by one.
