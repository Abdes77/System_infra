STATUS: DONE

Step TIMPU2S03: `intake/documents/answer.ts` (the two strict schemas, `checkOpening`, `checkPiece`, `findValue`), its two test files, the model ids in the RUNBOOK.

The full `pnpm verify` was not run, as the brief says; the orchestrator runs it.

## Attempt 2: the lookup was too slow

In the full verify of attempt 1 the 100-row test took 1,797 ms beside the other suites. Only `answer.ts` changed since; both test files are byte for byte those of attempt 1.

Where the time went (CPU profile): not in preparing the lines, which was already kept per line, but in judging every match again for every value. `000` stands 15,400 times in the test's lines, so 1.5 million places were judged with several patterns each; one lookup of `000` was about 90 % of the test.

What changed:
- Each edge of a match (inside a word, digit beside, separator, sign, group) is judged once per position of a line and kept, since it depends on the line alone.
- The places of a value in a line that no edge refuses are kept by value; the same value in many rows is searched once per line. Only the rules that depend on the row (`others`, `taken`) run each time.
- The search compares character codes, and a line's ways over its end are kept, not worked out per value.
- Found on the way: a value like `aaaa...` over a line end took time with the square of its length (190 ms for one lookup of 8,000 characters). The parts are now compared in one pass and the cell's text is built only for the place that is taken: 7 ms.

The 100-row test in vitest, 4 cores:

| | attempt 1 | attempt 2 |
|---|---|---|
| alone | 717, 683 ms (once 1,197) | 103, 103, 139, 110, 102 ms |
| beside 12 busy processes | 3,475, 3,572, 2,653 ms | 407, 472, 440, 421 ms |

Bench of `findValue` alone (20 lines of 10,000 characters, 100 lookups, throwaway script): `a` in `aaaa` 2,992 to 24 ms; `1` in `1111` 2,375 to 19 ms; `1` in `1,1,1` 1,714 to 17 ms; `000` in `000 000 ...` 1,507 to 208 ms; the same with other cells holding numbers 2,942 to 863 ms; `1,5` in `(1,5)` 1,256 to 230 ms. With 100 **different** values, where nothing kept by value helps: digits 2,743 to 507 ms, words 2,630 to 475 ms, groups 1,565 to 561 ms.

No result changed: a script outside the repository ran the code of attempt 1 and the new code on generated lines and values (words, numbers with every separator, grouping space, sign and bracket, Arabic digits, Han, kana, Thai, surrogate halves, `<`, soft hyphens, values cut from the lines and over line ends): 1,280,000 calls of `findValue` (about 567,000 with a hit), 160,000 of `checkPiece` (about 150,000 rows) and 160,000 of `checkOpening`, every result equal. The script does see a difference: against two copies of the old code with one rule broken it stopped at once.

## Done when

1. Both test files pass with the counts. Check 1 of the plan (vitest on `answer.test.ts` and `request-body.test.ts` with `answer:#26 number:#14 limit:#5 body:#6`): `60 tests passed`, exit 0. There are 33 `answer:`, 15 `number:`, 5 `limit:` and 7 `body:` tests (4 of them made by a loop).
2. Typecheck, lint and check: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, each exit 0. The typecheck of the test folder (plan check 4) exit 0.
3. 100 rows in 20 lines of 10,000 characters: test `answer: looks up 100 rows in 20 lines of 10,000 characters in under a second` passed (300 lookups, about 110 ms alone, about 440 ms under load; figures above).
4. `docs/RUNBOOK.md` names the ids: plan check 2 exit 0; `git diff --numstat`: `16 0 docs/RUNBOOK.md` (no line removed).

Plan checks 1 to 6 and 8 to 11 (all but the one that reads this report and the one that reads the verify log) exit 0 on the final code. `vitest run packages/server/test/intake/documents`: 7 files, 153 tests passed.

## Interface:

`packages/server/src/intake/documents/answer.ts`
- `openingSchema`: zod object for `OpeningAnswer` (`layout` enum, `turn` literal 0, 90, 180, 270)
- `pieceSchema`: zod object for `PieceAnswer`
- `findValue(value: string, lines: readonly ShownLine[], row: { others: readonly string[]; taken: readonly Place[] }): { text: string; place: Place } | null`. The lines given follow each other in the order given (hand it `shown`, or a run of it).
- `checkOpening(object: unknown, shown: readonly ShownLine[]): { ok: false } | { ok: true; tables: ExtractTable[]; layout: Layout; notices: Notices }`
- `checkPiece(input: { piece: LinePiece; object: unknown; shown: readonly ShownLine[]; tables: readonly ExtractTable[] }): { ok: false } | { ok: true; tables: ExtractTable[]; rows: ExtractedRow[]; unused: number[]; notices: Notices }`

For the caller: `notices` holds only codes that happened; the counts are of one answer and are added up by the caller. `turn` of the opening is checked by the schema and not returned (the interface has no field for it).

## Model ids:

Request bodies with a stubbed `fetch`, `task: 'intake.extract'`, piece schema (ai 7.1.1, @ai-sdk/amazon-bedrock 5.0.154). `format` = `output_config.format`, no tool; `forced` = tool `json` with `tool_choice: {type: 'any'}`, no format.

- default route, format: `claude-opus-5-5`, `claude-opus-5-6`, `claude-sonnet-5-6`, `claude-sonnet-5-5`, `claude-unknown-9`
- EU route, format: `eu.anthropic.claude-opus-5-5`, `eu.anthropic.claude-opus-5-5-20260101-v1:0`, `eu.anthropic.claude-sonnet-5-5`, `eu.anthropic.claude-opus-5`, `eu.anthropic.claude-sonnet-5`, `eu.anthropic.claude-fable-5-1`, `eu.anthropic.claude-opus-4-6`
- EU route, forced: `eu.anthropic.claude-opus-5-6`, `eu.anthropic.claude-sonnet-5-6`, `eu.anthropic.claude-opus-4-8`, `eu.anthropic.claude-opus-4-7`, `eu.anthropic.claude-sonnet-4-6`, `eu.anthropic.claude-haiku-4-5-20251001-v1:0`, `eu.anthropic.claude-unknown-9`

`request-body.test.ts` holds both schemas on both routes for `claude-opus-5-5` and `eu.anthropic.claude-opus-5-5`, and the forced tool for `opus-5-6`, `sonnet-5-6` and an unknown id. The other ids were tried once by a script that is not kept. That an id is real or offered on Bedrock was not checked: only what the SDK sends for it.

## Code reuse (rules 14 and 15)

No package search: the lookup and the number rules are this product's own check, the rest is small glue. Reused: `neutral` (knowledge/model.ts), `cutName`, `findName`, `joinSpaces` (names.ts), zod, `askModel` as it is. Nothing was copied from elsewhere. Attempt 2 added no search either: it only reorders this check.

UI left out: none.

## Deviations:

Choices where the brief left room, each also a line in `docs/DECISIONS.md`:
- `checkPiece` joins two cited lines over a line end only when they are neighbours in `shown`; `findValue` takes the lines given as neighbours.
- A place counts as held by another cell when the characters overlap, not only when the place is the same.
- In the number rules the other cells count a grouped number as one number and the last group of a run with its decimals; several left-over groups need as many numbers.
- A stored cell or name has a lone half of a surrogate pair and NUL replaced by U+FFFD (they could not be written as JSON to the database). Otherwise the cell is the document's characters.
- `columns_over_limit` counts cells dropped; in the opening, columns.
- The same column named twice in one answered table is one; the first value found is its cell.
- A line cited by any answered row counts as used, also when that row is dropped for its shape.

A value does not run through a cited line that holds only white space (the parts join with one space only).

For TIMPU2S02 and later: nothing in `types.ts` had to change.

Skipped: none (no live check is part of this step).

Time notes: the figures of the 100-row test stand under "Attempt 2". The 10,000-row test took 84 to 104 ms alone.
