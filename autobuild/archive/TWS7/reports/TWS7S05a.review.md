# Review of TWS7S05a

Verify: exit 0 in 1034 s

Two problems found and fixed. Each new test failed before its fix. No frozen contract file was changed by the step or by this review.

## Found and fixed

1. **Medium: a hidden picture took the place of the first picture of the page.** `src/render/page.tsx` chose the section with the first picture by its content. `hero` `plain`, `text` `plain` and `highlight`, and `services` `prices` keep a picture in their content but show none. After such a section every picture the page did show was loaded late, the largest one too. Now the renderer asks what the section renders. The contract `PartDef` is unchanged, so the parts of other tracks need nothing. Cost: a section with a picture in its content, up to and including the first that shows one, is rendered twice. Test: `test/parts/first-picture.test.tsx` (four variants). One line in `docs/DECISIONS.md`.
2. **Low: a blank address in `contact`.** The schema accepts `''` and white space as `address`; the page then had the label "Address" over nothing. It now counts as none, and a map beside it is still shown. Test: `test/parts/contact.test.tsx`, "takes an address without words for none", both variants.

## Seen and left

- `sizes` of pictures is approximate in two places: `panel` of `hero` takes 7 of 12 columns and says `half`; `cards` of `services` has two columns between 768 and about 910 px and says `third`. The browser may pick a slightly smaller file there. For the steps that measure speed and pictures.
- The builder's report counts two rows of KWS2 in `docs/KPI_LOG.md`; the commit has three, and this review's run added a fourth.

## Checked

- Read: the four parts, their CSS and samples, the kit, the fields, the address reader, the catalogs, the three examples, the tests and the section in `docs/HOWTO.md` against the brief.
- `pnpm test packages/site`: 25 files, 947 tests passed.
- `node tools/kpi/sites.mjs --only KWS2 --gate`: exit 0, 0 violations on 98 pages, 4 parts, 11 variants; incomplete 473, not gone through.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full `pnpm verify`, one run, because the shared renderer and `docs/DECISIONS.md` changed: 1,602 files passed, 26 skipped; 63,251 tests passed, 48 skipped.
- Pictures: looked at six of those the builder had left in `.tmp/pics` (craftsman in English at 1,280 px, restaurant in Arabic at 390 and 1,280 px, `services` and `hero` in Arabic). Nothing to correct. They were taken before the two fixes and not taken again.
- Nothing copied from elsewhere, so no row in `THIRD_PARTY.md` is due.

Files changed by this review: `packages/site/src/render/page.tsx`, `packages/site/src/render/clean.ts` (a comment), `packages/site/src/parts/contact/index.tsx`, `packages/site/test/parts/contact.test.tsx`, `packages/site/test/parts/first-picture.test.tsx` (new), `docs/DECISIONS.md` (one line); by the KWS2 command `autobuild/kpi.json` and `docs/KPI_LOG.md`.
