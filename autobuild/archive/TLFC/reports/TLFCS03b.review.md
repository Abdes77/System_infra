Two problems found and fixed, both in `tools/finder/squares.mjs`, each with a test in `tools/finder/test/squares.test.ts`.

1. **Medium: a place without a position was packed at 0, 0.** `tileOf(null, null, 8)` gave the tile `128, 128`, because arithmetic takes `null` for 0,
   and `packSquare('8-128-128', ...)` wrote such a place with `lat: 0, lng: 0`. A database gives `null` for a missing coordinate, so the place would have moved off Africa without a word.
   Now `tileOf` throws `not a position` for everything that is no number (5 new cases: `null`, `undefined`, `''`, `'59.3'`, `true`).
2. **Low: `NaN` or `Infinity` in a number of a place was written as `null`.** `confidence: NaN` became `"confidence":null`, which the type does not allow.
   `packSquare` already refused `undefined` for this reason; now it refuses these too, with id and member.

No existing case was changed or removed.

What was checked without a finding:

- **Two runs that differ.** Ids are sorted by code point and an id that comes twice is refused, so no tie is left; the squares are sorted by name, so the order of the map does not show. No locale, clock or random value is used.
- **Tile edges.** A scratch program took every edge of zoom 14 in both directions, at 7 offsets up to 0.000001 degrees, poles and longitude 180 included: a place and its rounded coordinates always had one tile,
  that tile agreed with the inverse formula, rounding twice equalled rounding once, and `squareOf` found the square. No place fell in none.
- **Cutting.** 5,000 and 5,001 places, exactly 4 MiB and one byte more, the longer names of parts counted in the size, parts only at zoom 14 or by size.
- **Tests.** They assert real values and mock nothing; the property cases print their seeds.
- **Scope and licences.** Only the owned files, the report, four lines at the end of the track's section of `docs/DECISIONS.md` and the orchestrator's state. No package added; the report names no copied file. No frozen contract file changed.

For later steps (nothing to change here):

- TLFCS04: its brief drops only rows with "no finite coordinates". A latitude beyond 90 or a longitude beyond 180 must be dropped as `position` too, since `tileOf` throws for it. The builder's report says so as well.
- Same bytes hold for one build of zlib. Another Node version, possibly another kind of processor, may pack the same text into other bytes; the brief fixes `gzipSync`, so this stays. An import continued on another machine may then store files anew.
- `pnpm typecheck` reads neither file of this step. A run of `tsc --strict` on the test file by hand, which imports `squares.mjs`, exits 0; it does not check the body of the `.mjs`.

Commands, after the last edit: `pnpm test tools/finder packages/server/test/finder` (6 files, 151 tests passed); `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
The full verify was not run again after these edits, as the brief says (TLFCS17 does); the builder's log, from before them, ends with `VERIFY-END exit 0 in 1624 s`.
