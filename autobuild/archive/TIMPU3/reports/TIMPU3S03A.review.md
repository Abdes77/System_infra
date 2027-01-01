# Review of TIMPU3S03A

Four problems found, none serious; all repaired.

## Found and changed

1. **Medium. A picture of another size than its piece states passed `checkDrawn` as `fits`.** A piece that said 100 x 142
   with a JPEG header of 9000 x 9000 was let through. The model is told the stated size and the places in its answer are read
   by it, and the adapter counts tokens from the header, so both would have been wrong without a word. `pictures.ts` now reads
   the size in the header (`image-dimensions`, already used by the adapter; nothing is decoded) and answers `other`. `refused`
   still goes first. Test added.
2. **Low. A size that is no whole number passed.** A `whole` piece 1.5 or `Infinity` high was `fits`, and a band 895.5 high
   too; the number stands in the text sent to the model. Now `other`. Test added.
3. **Low. The tolerance of "within one pixel row" depended on rounding.** At some page heights a piece exactly one row too
   low was `fits` (16 of 4,916 tried), at all others `other`. The limit is now a hair under one row. The test goes through
   every height from 897 to 8,928 and fails with the old limit.
4. **Low. The header of `estimate.ts` said that the figures are the most.** They are not for a page that lies on its side
   (the builder's own `Risk:`). The comment now says so; no figure changed.

One line added at the end of `docs/DECISIONS.md` for number 1: a later test that makes pieces by hand has to give them a JPEG
header of their size (TIMPU3S03B, TIMPU3S04).

## Checked, nothing to change

- The bands against the package's `cutBands`, `halveBand` (490, 287, null), `stripOf` for all four turns, `drawnWidth`
  against the reader's own limits (it rounds the height, we round up; its limit of a side cannot be reached at 800 wide).
- The requests: names through `sendable`, nothing of the document's lines, notices, file name or page numbers; the two system
  texts word for word; the schema as structured output on both routes.
- The estimate: same figures without `pictures`; one look; the cap of 400 turns; 50 tall pages take about 10 ms.
- The limit of `hiddenText` is stated in the header of `pictures.ts` and nowhere more is claimed; a missing field stays missing.
- The two wiring tests; only types of `@erp/intake-docs` in the server's source; no secret, no stub, no copied file.
- No frozen contract file and no path under `protect` was changed, by the step or by this review.

## Left as it is

- `checkDrawn` answers `fits` for an empty list of strips with no pieces. The brief says 1 to 20 strips; the asker
  (TIMPU3S04) must not ask for none.

## Commands

All 12 checks of the step in `autobuild/plan.json`, run after the changes: exit 0 (466 tests passed in
`packages/server/test/intake/documents`; `pnpm typecheck`, `pnpm lint`, `pnpm check` exit 0). The full `pnpm verify` was not
run again, as the brief says for the reviewer.

Tests corrected: none
