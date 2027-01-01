STATUS: DONE

# TIMPU3S03A: the seam for pictures, their requests, the choice of pages, the estimate

Verify: exit 0

## Done when

### Every check of this step passes, and `pnpm verify` exits 0

The step's checks from `autobuild/plan.json`, run on the merged base (HEAD a84eb59e52) before the full verify, all exit 0.
The checks that read this report or the verify log can only run after it; the verify-log condition was tried by hand (below).

- `pnpm exec vitest run packages/server/test/intake/documents` with the title counts: `463 tests passed`. In this step's files:
  `source:` 14 and `hidden:` 4 (page-source.test.ts), `fits:` 12 and `chooses:` 10 (pictures-seam.test.ts), `asks:` 12 and
  `body:` 2 (picture-request.test.ts), `estimate:` 7 (pictures-estimate.test.ts), `wiring:` 7 (wiring.test.ts).
- The `tsc` check over the test files, the four files present, the two system texts word for word, the scan for loaders of the
  document reader and for the four picture functions, the two DECISIONS lines: exit 0.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0.

Full run, `nohup sh -c 'pnpm verify; echo "exit $?"'` into `.tmp/timpu3s03a-verify.log`, all CPUs, nothing beside it, no file changed:

```
 Test Files  3512 passed | 41 skipped (3553)
      Tests  154133 passed | 89 skipped (154222)
verify: pnpm test ok in 3378.3 s
verify: ok in 3378.4 s
exit 0
```

After it, no file of `packages`, `tools`, `apps`, `.dependency-cruiser.cjs` or `pnpm-lock.yaml` that is changed or new is newer than the log.

### The report has `Interface:`, `Seam:`, `Tests corrected:` and `Risk:`

Below.

Interface:

`packages/server/src/intake/documents/pictures.ts`
- `type HiddenState = 'none' | 'some' | 'unknown'`
- `interface Strip { from: number; share: number }`
- `type Cut = 'bands' | 'whole' | { strips: Strip[] }`
- `interface DrawInput { page: number; turn: Turn; width: number; cut: Cut; signal?: AbortSignal }`
- `interface DrawnPieces { page: number; turn: Turn; width: number; height: number; pieces: Band[]; hiddenText?: HiddenState }`
- `interface PageSource { draw(input: DrawInput): Promise<DrawnPieces> }`
- `class NoPictureError extends Error { readonly how: 'again' | 'never'; constructor(how: 'again' | 'never') }`
- `stripOf(turn: Turn, onPage: Box): Strip`
- `bandStrips(height: number, limits?: Partial<Limits>): Strip[]`
- `bandPiece(page: number, turn: Turn, strip: Strip, height: number): BandPiece`
- `wholePiece(page: number, turn: Turn): WholePiece`
- `halveBand(piece: BandPiece, height: number, limits?: Partial<Limits>): [BandPiece, BandPiece] | null`
- `checkDrawn(asked: DrawInput & { height?: number }, drawn: DrawnPieces): 'fits' | 'other' | 'refused'`

`picture-pages.ts`
- `interface PictureChoice { ask: number[]; notSent: number[]; over: number[] }`
- `pictureChoice(input: { pages: readonly number[]; docPages: readonly DocPage[]; setting: SendSetting; limits?: Partial<Limits> }): PictureChoice`
- `drawnWidth(page: DocPage, turn: Turn, limits?: Partial<Limits>): number | null`
- `isTall(page: DocPage, turn: Turn, limits?: Partial<Limits>): boolean`

`picture-request.ts`
- `PICTURE_OPENING_SYSTEM: string`, `PICTURE_PIECE_SYSTEM: string`, `pictureSchema` (zod object)
- `interface PictureRequest { system: string; user: string; files: ModelFile[] }`
- `buildPictureOpening(input: { picture: Band; tables: readonly ExtractTable[]; found: readonly FoundTable[] }): PictureRequest`
- `buildPicturePiece(input: { picture: Band; piece: PicturePiece; height: number; tables: readonly ExtractTable[] }): PictureRequest`

`types.ts` (added): `type BandPiece`, `type WholePiece`, `type PicturePiece = BandPiece | WholePiece`; `LIMITS.bandRows`, `bandOverlapRows`,
`smallestBandRows`, `drawnWidth`, `narrowestWidth`, `drawnPixels`, `tallPage`, `cardsPerPicture`, `stripsPerDraw`, `drawTries`, `drawMs`.

`estimate.ts`: `estimateReading` takes `pictures?: true`; `ESTIMATE.pictureOutput`; `requestTokens(request: Pick<ExtractRequest, 'system' | 'user'>, kind: 'opening' | 'piece' | 'look' | 'picture'): number`.

`request.ts` (now exported, unchanged in behaviour): `FOUND_TABLES`, `sendable`, `tablesBlock`, `eachOnce`.

`test/intake/documents/page-source.ts`
- `interface PageSourceOptions { hiddenText?: HiddenState | ((page: number) => HiddenState | undefined); runner?: ReaderRunner }`
- `pageSource(bytes: Uint8Array, options?: PageSourceOptions): PageSource & { readonly drawn: { page: number; turn: Turn; width: number; cut: Cut }[] }`
- `photoOf(bytes: Uint8Array, page?: number): Promise<Uint8Array>`
- `hiddenTextOf(bytes: Uint8Array, page?: number): Promise<HiddenState>`

Seam: `packages/server/test/intake/documents/page-source.ts` is the one file to change when `drawCuts` is in main. Its `draw`
becomes one call, `drawCuts({ bytes, page, width, turn, cut, signal }, runner)`, whose `pieces`, `width`, `height` and
`hiddenText` are handed on; the calls of `drawPage`, `cutBands`, `wholeImage` and `cropPlace` and its own cache of drawn pages
go. `hiddenText` then comes from the reader, so the option that states it and `hiddenTextOf` are needed only as far as a test
wants to force an answer. A `DocReadError` with code `time` stays `again`, every other `never`. pictures.ts keeps its shape.

Tests corrected: none

Risk:
- The estimate counts each page as the file shows it (turn 0), because the turn is known only after the look. A page that lies
  on its side gets more bands once set upright: an A4 page of 1240 x 1754 stored lying is counted with 2 bands and drawn with 3.
  So for such pages "the figures are the most" (header of estimate.ts) does not hold. The token budget of twice the estimate
  (`budgetTimes`) leaves room; TIMPU3S04 should not treat the estimate's turns as a ceiling.
- Nothing in the server produces `hiddenText` yet. Everything but `none`, also a missing member, has to be held back by
  TIMPU3S04; the field knows text objects only, not faint writing in the pixels of a scan or a photo.
- `PageSource` is shaped after a call of another track that is not in main; if `drawCuts` arrives with another shape, pictures.ts
  changes too.
- The output figure of a band (2,000 tokens) is calculated, not measured: there is no model key.

Verify notes:
- The run of attempt 1 was stopped by the orchestrator on one red outside the step, `one that never answers is worker_down after
  5 s` (`packages/server-admin/test/fleet/asleep.test.ts`); its log is `.tmp/timpu3s03a-verify-1-stopped.log`. This attempt's
  single whole run on the newer main is green.
- Main had brought new workspace packages, so `pnpm install --frozen-lockfile` was run first (lockfile unchanged).

Time notes: no test failed on its time limit; the slowest test of this step's files took 841 ms (page-source.test.ts).

Existing code (rule 14): nothing here is a generic format or protocol; what is used is the installed `zod` and the types of
`@erp/intake-docs`, and in test code its drawing functions. No registry search, nothing copied.

Deviations: none from the brief's interface. The choices made where it left room are the `TIMPU3S03A:` lines at the end of `docs/DECISIONS.md`.

Skipped: none.
