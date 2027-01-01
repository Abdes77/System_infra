# Spec of track TIMPU3: rows out of pictures

Part 40, documents (`docs/design/part-40-documents.md`; decisions D4 to D7, D9, D11, D12, D15;
sections 4, 9 and 10.2). The model adapter learns to send pictures, and `intake.extract` reads
scanned pages, photos of business cards and ledgers. Every value from a picture carries an
approximate place and the mark that code could not check it. Step ids are `TIMPU3S01` to
`TIMPU3S07`. No migration, no online step, no procedure, no job, no screen. Branch
`claude/final-build-timpu3`. Needs: TIMPU2, T13D, T13E and T13F in `main`. It uses only T13F's work,
but T13E rewrites `adapters/model.ts` and design `part-40.md` 13.3 lets part 40 edit that file only
when all three are in. The chain rules are `autobuild/CHAIN.md` with the differences of
`autobuild/CHAIN_D.md`.

## Where the track starts

- `packages/server/src/adapters/model.ts` after T13E and T13F: a user message's `content` is a
  string, mapped in `toSdkMessages`; the stand-in matches fixtures on the last user text and counts
  tokens from the JSON of the messages. Read T13E's `runModelSteps` and scripted stand-in first:
  they stay as they are.
- `@erp/intake-docs`: `drawPage`, `cutBands`, `wholeImage`, `Band.toPage`; the groups `scan`,
  `photo`, `hand`.
- `packages/server/src/intake/documents/` (TIMPU2): pieces, state, reading, checks, evaluation.

## Requirements

- **Q40.450 Pictures in the adapter.** `ModelFile` and `files?` on the user message exactly as
  design section 4: files before the text as the AI SDK's file parts; at most 4, each at most
  3,750,000 bytes, `image/jpeg` or `image/png` with bytes of that type; refused before any call with
  a plain programming error. The standard and the EU route send the same. The stand-in counts tokens
  by picture size, read from the picture's header with the package TIMPU1 chose. T13E's `promptText`
  reads text parts only and stays so. No log, error or listener for tests holds the bytes: the
  provider's error carries the whole request body, so it is turned into the adapter's own error
  before it leaves. A message without `files` makes the same request as before, byte for byte
  (proven on the existing callers' fixtures).
- **Q40.451 The opening turn of a picture document.** The first picture page whole: tables, columns,
  layout, turn. `none` ends the document. Later pages turned the other way: a page whose bands give
  no row is looked at whole once more for its own turn.
- **Q40.452 Picture pieces.** Drawn once a run and page, in the reader's own process (design 10.1),
  before the first turn; if less than 10 s are then left no turn starts and the next run draws
  again, at most three times, then the page is unread. Bands, or the whole picture for `cards`;
  halving to 280 pixels; the request and schema of design 10.2; rectangles in pixels of the picture
  sent.
- **Q40.453 Joining and places.** Band positions to page positions; the rows of overlapping bands
  joined as design 10.2; a value's place as D11; `from: 'picture'`; `unsure`; an impossible box;
  `cards_too_many`.
- **Q40.454 Mixed documents.** A PDF with text pages and picture pages gives one bundle, in page
  order; a table going on from a text page to a picture page is one table.
- **Q40.455 The evaluation.** `scan`, `photo` and `hand` with KIMP34's figures; places right when
  the expected value's middle lies in the answered box (reported); injection written in a picture; a
  landscape and a letter give no rows; live when a key is set, otherwise "not live" and the line in
  `docs/HUMAN_TODO.md`.
- **Q40.456 Measuring the sizes.** With a key: bands of 896 and 448 pixels, seconds and tokens; D5
  and D6 set again if fewer than 95 % of turns end within 12 s; figures in `docs/DECISIONS.md`.
- **Q40.457 The hosted build.** What TIMPU's Q40.482 proves for reading holds for drawing: the
  reader's process file, `@napi-rs/canvas` and `pdfjs-dist` with its worker file are in the server's
  built output for Linux, and a page is drawn from that output, not from the sources; the added size
  is reported. If TIMPU is in `main` first, its proof is run again and only extended. If the build
  cannot carry them, the step stops and reports.
- **Q40.458 Documents.** `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/HOWTO.md` (sending a
  picture to the model), `docs/DECISIONS.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KIMP34 pictures | `scan` and `photo`: rows right at least 93 %, error at most 7 %, invented at most 0.5 %; `hand`: reported | `pnpm ai:eval --task intake.extract` (live when a key is set) |
| KIMP35 safety, pictures | 100 % | the same |
| Other AI tasks | unchanged: their suites and stand-in evaluation pass with no test changed | `pnpm test packages/server/test/ai`, `pnpm kpi:ai` |
| Cost and time | reported per page | the evaluation's report |

## What changes for people using the app

Nothing yet. With TIMPU, scans and photos can be read.

## Independent review

Step TIMPU3S06, by an agent that did not see the work: can a picture change anything but rows; can
bytes of a picture, or another caller's picture, reach a wrong request or a log; does any existing
caller of the adapter behave differently? Opus at high, with its line in `autobuild/FABLE_OWED.md`.

## Frozen clauses changed

None expected. A contract test of the adapter that must change follows `CLAUDE.md`.

## Out of scope

Pictures in the chat or in workflows; sending PDFs or any file but the two picture types; HEIC;
naming a person from a face (the provider's model does not, and the instructions do not ask).

## Decisions taken by default

- No second reading to check the first (D11); if KIMP34 is missed live, the report proposes it with
  its cost.

## Step outline

Tier and effort are suggestions. The gates follow `autobuild/CHAIN_D.md` and difference 8 of
`autobuild/CHAIN_C.md`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPU3S01 | Pictures in the adapter | build | Q40.450 with the proof for existing callers | opus, high | opus, high | Q40.450 |
| TIMPU3S02 | The hosted build | build | Drawing from the built output; its size | opus, high | opus, medium | Q40.457 |
| TIMPU3S03 | Opening turn and picture pieces | build | Layout, turn, bands, whole pictures, halving | opus, high | opus, high | Q40.451, Q40.452 |
| TIMPU3S04 | Joining, places, mixed documents | build | Overlaps, places, marks, one bundle | opus, high | opus, high | Q40.453, Q40.454 |
| TIMPU3S05 | The evaluation; sizes and targets | test | The cases; sizes measured; instructions tuned on half, read on the other half | opus, high | opus, high | Q40.455, Q40.456 |
| TIMPU3S06 | Harden: independent review | harden | The reading above; findings repaired with a case each | opus, high | opus, high | all |
| TIMPU3S07 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs in the report; Q40.458 | sonnet, medium | sonnet, medium | Q40.458 |

Order: as numbered.
