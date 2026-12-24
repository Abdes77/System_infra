# TAS9S02 · Pictures: header, limits, cutting

## Outcome

The bytes of a JPEG or PNG become a copy that holds only what is needed to show the picture. The server never decodes a
picture (design D13: so no separate process is needed, and a picture made to do harm is only copied).

`packages/server/src/assistant/files/pictures.ts`, pure, no database, no I/O:

```ts
export type PictureCode = 'picture_too_large' | 'picture_turned' | 'picture_kind' | 'damaged';
export type CutPicture =
  | { ok: true; mediaType: 'image/jpeg' | 'image/png'; width: number; height: number; bytes: Uint8Array }
  | { ok: false; code: PictureCode };
export const MAX_PICTURE_SIDE = 2576;
export const MAX_PICTURE_BYTES = 3_750_000; // of the copy
export function cutPicture(bytes: Uint8Array): CutPicture; // never throws, never loops, time linear in the input
```

Kind by the first bytes, whatever anyone claims. GIF, WebP and anything else: `picture_kind`.

**JPEG.** One bounded walk over the markers.
- Kept: `SOI`, `DQT`, `DHT`, `DRI`, `SOF0`, `SOF1`, `SOF2`, every `SOS` with its data (restart markers and `FF00` included), `EOI`.
- `APP0` only when it is `JFIF`, written again without its thumbnail (thumbnail size 0 by 0). `APP0` `JFXX` is a thumbnail: cut.
- `APP2` only when it starts `ICC_PROFILE\0`. An `APP2` of kind `MPF` lists further pictures: cut.
- `APP14` only when it starts `Adobe` and has its fixed length: without it CMYK and some RGB pictures show wrong colours. It holds no
  personal data; its two flag words are written as 0.
- Every other `APPn` (Exif, XMP, IPTC), `COM`, unknown segments, and everything after the first `EOI`: cut.
- Another `SOF` kind: `picture_kind`. A second `SOF`, `SOS` before `SOF`, a height or width of 0, precision other than 8, components
  other than 1, 3 or 4, a segment length that runs past the end, no `SOS`, no `EOI`: `damaged`.
- Orientation (tag 0x0112 of IFD0 in the first Exif `APP1`, both byte orders, bounded reads): 2 to 8 is `picture_turned`. An Exif block
  that cannot be read counts as not turned and is cut.

**PNG.** Signature, then chunks. Kept: `IHDR` (first, once, 13 bytes), `PLTE`, `tRNS`, `gAMA`, `sRGB`, `iCCP`, `pHYs`, `IDAT`, `IEND`.
All others are cut (texts, `eXIf`, `tIME`, the animation chunks), as is everything after `IEND`. A wrong checksum of a kept chunk
(`crc32` of `node:zlib`), a length past the end, no `IDAT`, no `IEND`: `damaged`. An `eXIf` with orientation 2 to 8: `picture_turned`.

Limits: longest side over 2,576 or a copy over 3,750,000 bytes is `picture_too_large`. The size check uses the header before anything
is copied. A header that names a size other than the data shows only as a broken picture: it cannot be found without decoding.

The spec keeps all of `APP0` and `APP2` and cuts `APP14`. That would leave thumbnails in (its KPI asks 0) and spoil colours: the rule
above is decided in the plan. Put one line per deviation in `docs/DECISIONS.md` only if you deviate from this brief.

**Tests** in `packages/server/test/assistant-files/pictures.test.ts` with generators in `packages/server/test/assistant-files/hostile.ts`
(seeded, no random run to run; TAS9S03 adds the texts to the same file):
- at least 120 hostile pictures (cut at many places, wrong lengths, repeated headers, endless segments, a PNG called JPEG, huge sizes in
  the header, orientation loops in Exif): each ends in a code or a valid copy, none throws, none takes over 2 s;
- memory: one child process runs the whole hostile set and its resident memory grows by at most 128 MB;
- 40 photos made from a small real JPEG and PNG with place, maker, model, Exif thumbnail, XMP, IPTC, comment, `MPF`, `JFXX`, bytes after
  the end, each holding a marker text: 0 copies hold a marker, and tables and picture data are byte for byte the original's;
- cutting a copy again gives the same bytes; a 1.5 MB photo's p95 of 50 runs is printed as `KTAS9C picture p95 <n> ms`.

## Read

- `packages/server/src/files/detect.ts` lines 1 to 35 and 130 to 175 (style, `file-type`)

Rule 14: look first at installed packages (`file-type`, MIT; `buffer-image-size` is in the lock file only through another package),
then once on npm (`image-size`, `exif-reader`), licences MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL only; a copied file gets a row in
`THIRD_PARTY.md`. The walk that cuts already passes size and orientation, so an own bounded walk is expected; say `Rule 14:` and
what was looked at in the report.

## Owns

- `packages/server/src/assistant/files/pictures.ts`; `packages/server/test/assistant-files/pictures.test.ts`, `hostile.ts`, `fixtures/**`

## Do not change

- `packages/server/src/files/detect.ts` and its tests: what may be uploaded stays as it is.
- Other sessions build TAS8 (`packages/server/src/assistant/*.ts`, `assistant/rules/**`, `test/assistant/**`, `middleware/**`, migrations 4600 to 4609) and TAS10 (`assistant/screens.ts`, `packages/runtime/src/render/**`, `packages/api-contract/src/schemas/screen.ts`): never create or change those.
- Frozen files (`packages/*/test/contract/**`, `docs/contracts/**`): none changes in this track. `docs/design/**`, `autobuild/**` except your report.

## Interfaces

- Provides `cutPicture` and the constants to TAS9S03 (the picture reader) and TAS9S05.

## Commands

Start the database first: `pg_ctlcluster 16 main start`. While you work run only this step's own tests. Then
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (the gate runs them again). Last, when
every file is final, one full verify to its end, in the background, nothing edited and nothing else running meanwhile
(20 to 25 minutes on this container):

```sh
mkdir -p .tmp/tas9; cat > .tmp/tas9/verify.sh <<'SH'
L=.tmp/tas9/verify-$1; rm -f $L.log; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tas9/verify.sh TAS9S02 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas9/verify-TAS9S02.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas9/verify-TAS9S02.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; over 1,000 s is no failure of this step. After any later edit of code, and in a
new attempt that changed code, run it again: the gate refuses a log older than a changed file. A red test: its cause in an earlier step of this track is
repaired here (unless the file is protected) and named under `Deviations:`; one that has nothing to do with the track and is red twice is `STATUS: BLOCKED` with its
name. Never raise a limit, skip or loosen a test.
Report lines the gate looks for stand alone, from the first character, no bullet, no bold: `Verify: exit 0 in <n> s`, `Rule 14: …`.

## Done when

- `pnpm test packages/server/test/assistant-files` passes with the cases above
- no error, message or log line of the module holds a byte or name of a file
- the commands above pass and the report has its `Verify: exit 0` and `Rule 14:` lines

## For the reviewer

You did not see the work. Try to get a marker through: a second Exif block, metadata between two scans of a progressive JPEG, fill bytes
before a marker, `APP2` split in parts, a lower-case PNG chunk. Try to make the walk slow or loop. Repair with a case for each finding.
If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass. Do not run
the full `pnpm verify`: this replaces "keep pnpm verify passing" of your prompt (TAS9S08 runs it on the final code).
Flag as MUST a second implementation of something the repository already has (builder rule 15).

## Out of scope

- Reading from the object store, the registry, texts (TAS9S03); turning pictures (TAS9S06 does it in the browser).
