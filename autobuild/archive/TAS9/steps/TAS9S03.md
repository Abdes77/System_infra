# TAS9S03 · Readers, text and CSV

## Outcome

One registry turns the bytes of a clean file into content. TAS12 later adds PDF, Word, e-mail and spreadsheets through it, so its shape
is a contract. `packages/server/src/assistant/files/readers.ts`:

```ts
export interface FileReader { kinds: readonly string[]; read(bytes: Uint8Array, name: string, signal: AbortSignal, info: { complete: boolean }): Promise<FileContent>; }
export type FileContent =
  | { kind: 'picture'; mediaType: 'image/jpeg' | 'image/png'; width: number; height: number }
  | { kind: 'text' | 'table' | 'document'; pages: number; lines: { n: number; page: number; text: string }[]; notices: string[] }
  | { kind: 'other'; code: FileCode };
export type FileCode = 'kind_not_readable' | 'too_large' | 'damaged' | 'password' | 'reading_off' | 'too_slow' | PictureCode;
export function registerFileReader(r: FileReader): void;          // kinds are content types; a second reader for a kind throws
export function readContent(bytes: Uint8Array, contentType: string, name: string, options?: { complete?: boolean; timeoutMs?: number }): Promise<FileContent>;
export function kindOf(contentType: string): 'picture' | 'text' | 'table' | 'document' | 'other';
export const READ_TIMEOUT_MS = 8000;
```

`complete` (default true) is false when the bytes are only the start of the file; a reader that needs no such knowledge ignores it. Members of `FileContent` may be
added later when they are optional: TAS12 needs up to 4 page pictures of a scanned document.

The design's code list has no picture codes and none for time; they are added here (decided in the plan). `readContent` never rejects: no
reader is `kind_not_readable`, a reader that throws is `damaged` (its error is not logged with its text), 8 seconds over is `too_slow` and
the signal is aborted. `kindOf`: images `picture`, `text/plain` `text`, `text/csv` and spreadsheets `table`, PDF, Word, slides and ODT
`document`, ZIP `other`. The built-in readers are registered when the module loads, for `image/jpeg`, `image/png` (`cutPicture` of
`pictures.ts`), `image/gif`, `image/webp` (always `picture_kind`), `text/plain`, `text/csv`.

**Limits at one place** (`limits.ts`, applied by `readContent` to the lines of **every** reader, also those TAS12 adds later):
- Control characters except tab, the marks of `UNSAFE_CHARS` in `files/detect.ts`, and the invisible tag characters U+E0000 to U+E007F are
  removed, notice `marks_removed`; half a surrogate pair becomes U+FFFD. Joiners used by scripts and emoji stay. Reuse the pattern (export it).
- At most 200,000 characters, each line end counted as one, and at most 50,000 lines. What is over is left out at a whole line of the reader (a first line that alone
  is too long is cut inside, so something remains), notice `text_cut`. (Refusing instead would make a 1 MB text useless; the notice keeps it honest. Decided in the plan.)
- A line over 2,000 characters becomes several lines of the same page, never inside a surrogate pair, notice `line_split`: so a slice of 8,000
  characters always holds a whole line. Lines are numbered anew from 1; notices are merged, each once.

**Text** (`text.ts`): by the byte order mark UTF-8 or UTF-16 (both orders); without one strict UTF-8, else Windows-1252 (`TextDecoder` of
Node knows all). A NUL character left after decoding: `damaged`. Never decode more than the first `TEXT_READ_BYTES = 1_048_576` bytes, which
200,000 characters always fit in; TAS9S04 does not even load more. When the end is missing (`complete` false or more bytes than that), a character cut in two is no fault, an
unfinished last line stays as far as it goes and the notice is `text_cut`.
- Lines end at `\r\n`, `\n` or `\r`; numbered from 1; page 1; `pages` 1.

**CSV** (`table.ts`): decoded as text, line ends made `\n`, then one numbered line per row, cells joined by ` | `, a line break in a cell becomes a space.
Line 1 is the header row. Separator: the one of comma, semicolon and tab that occurs most outside quotes in the first row. Options (checked with 7.0.3; with
its defaults a short row or `5" pipe` stops the whole file): `relax_column_count: true`, `relax_quotes: true`, `record_delimiter: '\n'`, `to: 50000`. Collect the rows with `on_record`, so
they are there when the end throws. A quote still open at the end: when the end of the file is missing and the open part is at most 10,000 characters, the last row was only cut: drop it, `text_cut`.
Otherwise the file is given as plain lines with notice `table_damaged`. Cutting to the limits happens after parsing, at a whole row. If `packages/intake-files` exists in the tree, use its
encoding and separator reading instead. It does not today, and `parseCsv` of `procedures/csv-import.ts` knows only commas (Swedish Excel
writes semicolons), so use `csv-parse/sync` (MIT, 7.0.3, in the catalog): add it to `packages/server/package.json` as `catalog:`, run `pnpm install`.

`neutral()` in `packages/server/src/knowledge/model.ts` gets the word `export` if it is missing. Nothing is moved: TAS8 adds the same word.

**Tests** `readers.test.ts`, `text.test.ts`, `table.test.ts` beside `pictures.test.ts`: every rule above; at least 80 hostile texts and tables
added to `hostile.ts` (with the pictures at least 200), same limits as there (2 s, 128 MB in the child process); a reader that never
ends; a registered test reader that gives a line of 10,000 characters, a NUL, a direction mark and 300,000 characters; a CSV with short rows, with an inch mark, cut inside a quoted cell, with an
open quote at its start; a reader that throws an error holding a marker, which reaches no console line; `KTAS9C text p95 <n> ms` for a 1 MB text printed.

## Read

- `packages/server/src/assistant/files/pictures.ts`, `packages/server/test/assistant-files/hostile.ts` (TAS9S02)
- `packages/server/src/files/detect.ts` lines 28 to 125; `packages/server/src/knowledge/model.ts` lines 72 to 92

Rule 14: `csv-parse` is the package used; allowed licences MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL; a copied file gets a row in `THIRD_PARTY.md`.

## Owns

- `packages/server/src/assistant/files/readers.ts`, `limits.ts`, `text.ts`, `table.ts`; `packages/server/test/assistant-files/**`
- one word each in `knowledge/model.ts` and `files/detect.ts`; one line in `packages/server/package.json`; `pnpm-lock.yaml`

## Do not change

- `procedures/csv.ts`, `procedures/csv-import.ts`; the behaviour of `detect.ts` and its tests.
- Other sessions build TAS8 (`packages/server/src/assistant/*.ts`, `assistant/rules/**`, `test/assistant/**`, `middleware/**`, migrations 4600 to 4609) and TAS10 (`assistant/screens.ts`, `packages/runtime/src/render/**`, `packages/api-contract/src/schemas/screen.ts`): never create or change those.
- Frozen files (`packages/*/test/contract/**`, `docs/contracts/**`): none changes in this track. `docs/design/**`, `autobuild/**` except your report.

## Interfaces

- Consumes `cutPicture`. Provides the exports above to TAS9S04 and TAS9S05 and later to TAS12.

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
nohup setsid bash .tmp/tas9/verify.sh TAS9S03 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas9/verify-TAS9S03.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas9/verify-TAS9S03.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; over 1,000 s is no failure of this step. After any later edit of code, and in a
new attempt that changed code, run it again: the gate refuses a log older than a changed file. A red test: its cause in an earlier step of this track is
repaired here (unless the file is protected) and named under `Deviations:`; one that has nothing to do with the track and is red twice is `STATUS: BLOCKED` with its
name. Never raise a limit, skip or loosen a test.
Report lines the gate looks for stand alone, from the first character, no bullet, no bold: `Verify: exit 0 in <n> s`, `Rule 14: …`.

## Done when

- `pnpm test packages/server/test/assistant-files packages/server/test/knowledge/model.test.ts packages/server/test/files/detect.test.ts` passes
- `pnpm check:licences` and `pnpm install --frozen-lockfile --offline` exit 0
- `git diff` of `knowledge/model.ts` and `files/detect.ts` shows only the word `export` (and a comment)
- the commands above pass and the report has its `Verify: exit 0` and `Rule 14:` lines

## For the reviewer

You did not see the work. Check the limits at their edges, text that is slow for a regular expression, UTF-16 with a lone half pair (the
database refuses it in JSON), a CSV cut inside a quoted cell, and that a notice is given whenever something was left out.
If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass. Do not run
the full `pnpm verify`: this replaces "keep pnpm verify passing" of your prompt (TAS9S08 runs it on the final code).
Flag as MUST a second implementation of something the repository already has (builder rule 15).

## Out of scope

- The database and procedures (TAS9S04), the `<file>` block (TAS9S05), any kind beyond those named.
