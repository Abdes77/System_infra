# TIP9S03 · Identifiers and readings: one spelling, the check digits, a counter's value as exact text

## Outcome

One function turns whatever a person typed or a camera read into the spelling under which identifiers are compared, locked and stored, so
the same number never looks like two. Another says whether an identification number's check digit fits; a wrong one is only ever a warning (Q48.903).
A reading of a unit's counter is judged against the last one: always accepted, and marked when it is lower, because counters are replaced and people mistype; its value is a decimal held as text and never passes through a floating-point number (Q48.905).

## Read

- packages/units/src/identifiers.ts, src/check-digit.ts, src/readings.ts, src/types.ts (`UnitMeasure`), src/refusal.ts, test/random.ts (written by S01)
- packages/stock/src/quantity.ts (how this repository reads an exact decimal; the pattern, not to import)
- THIRD_PARTY.md lines 1 to 22 (how a copied file is recorded)

## Owns

- packages/units/src/identifiers.ts, src/check-digit.ts, src/readings.ts; packages/units/test/identifiers*.test.ts, test/check-digit*.test.ts, test/readings*.test.ts, test/reference-identifiers.ts
- THIRD_PARTY.md: one row; docs/DECISIONS.md: your lines at the end of the section `## Track TIP9: the pure rules of a unit`

## Do not change

- packages/units/src/index.ts, src/types.ts, src/api.ts, test/surface.test.ts: the fixed names; three other steps build on them

## Interfaces

```ts
const IDENTIFIER_LIMIT = 64;                             // written by S01, as CHECK_DIGITS, UNIT_MEASURES and MEASURE_UNITS
function normaliseIdentifier(value: string): string;
const CHECK_DIGITS = ['iso3779', 'iso10087'] as const;   // the names of @erp/industry-packs (TIP1); the arithmetic is only here
type CheckDigitName = (typeof CHECK_DIGITS)[number];
type CheckDigitResult = { result: 'right' | 'wrong' | 'none'; expected: string | null };
function checkDigit(name: CheckDigitName, value: string): CheckDigitResult;
// readings.ts
const UNIT_MEASURES: readonly UnitMeasure[];                    // 'distance', 'hours', 'count', frozen
const MEASURE_UNITS: Readonly<Record<UnitMeasure, readonly string[]>>;   // { distance: ['km', 'mi'], hours: ['h'], count: [] }, frozen
function measureUnitFits(measure: UnitMeasure | null, unit: string | null): boolean;
function normaliseReading(value: string): string;               // UnitRefusal reading_invalid
function compareReadings(a: string, b: string): -1 | 0 | 1;
type Reading = { value: string; at: string };                   // at: ISO time in UTC, YYYY-MM-DDTHH:mm:ss.sssZ
type ReadingJudged = { accepted: true; lowerThanLast: boolean; value: string; last: Reading };
function judgeReading(last: Reading | null, next: Reading): ReadingJudged;
```

**`normaliseIdentifier`**: Unicode NFKC (compatible characters made plain: full-width letters, superscript digits, ligatures), upper case without a
locale (`toUpperCase`, never `toLocaleUpperCase`), NFKC once more, then only letters (`\p{L}`) and decimal digits (`\p{Nd}`) stay, **then NFKC a last time**, because letters that a sign kept apart can now join (`'\u1100-\u1161'` gives the one letter `'\uac00'`). More than 64
characters (code points) are left after that: `UnitRefusal` `identifier_too_long`. Letters of every script stay, such as `Å`; `O` and `0` are never made equal. Text without a letter or digit gives `''`, which is no identifier:
callers take no lock for it and store none. Applying it twice gives the same as once.

**`checkDigit`** normalises the value itself first; one that is too long is `none`, it never throws.
- `iso3779` (a 17-character identification number). `none` with `expected: null` when the value has not 17 characters, or has one of `I`, `O`, `Q` or one outside `A` to `Z` and `0` to `9`: old units have shorter numbers and no digit.
  Else the digit is worked out: letters become numbers (A to H are 1 to 8, J to N are 1 to 5, P is 7, R is 9, S to Z are 2 to 9), the weights by place are 8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2,
  the sum modulo 11 is the digit, 10 is written `X`; it stands at place 9. Equal: `right`. Different: `wrong` where the digit is compulsory: the number begins with `1` to `5`, with `L`, or with `7` and a second character that is not `A` to `E`; else `none`; `expected` is the digit in both cases.
  Source, as a comment in the file: 49 CFR 565.15(c), tables III to V (the digit is compulsory in North America: regions 1 to 5, and 7F to 70 of the United States, while 7A to 7E is New Zealand, by the list of maker codes in Wikibooks, "World Manufacturer Identifier", read on 24 December 2026; the order of the second character is A to Z, 1 to 9, 0; China's GB 16735 uses the same one, region L; ISO 3779 itself leaves place 9 to the maker, so elsewhere a different character means nothing).
- `iso10087` (the 14-character identification number of small craft): always `{ result: 'none', expected: null }`, with the reason as a comment. See the decision below.

**Readings**
- **The form of a value**: digits, optionally a point and digits (`^\d+(\.\d+)?$` after blanks at both ends are taken off), at most 12 digits before the point and 6 behind it once needless zeros are gone. No sign, no comma, no exponent, no group signs:
  anything else is `UnitRefusal` `reading_invalid`. "Accepted always" is about lower values, not about text that is no number. An `at` in another form than above is refused the same way, so that two times compare as text.
- `normaliseReading` drops needless zeros (`'0012.50'` → `'12.5'`, `'7.0'` → `'7'`, `'000'` → `'0'`). `compareReadings` compares by value; both by text or `BigInt`, never `Number`, `parseFloat` or `toFixed`.
- `judgeReading`: `value` is the normalised value of `next`. `lowerThanLast` compares the two **values** only: true when `next` is smaller; an equal one is not lower, and without a `last` it is false.
  `last` in the answer is the reading to keep on the unit: `next` (normalised) when there was none, or when its value is not lower **and** its time not earlier than the last one's; else the old one. A lower reading does not change the stored last (decision of the spec; a person can correct it), and one entered late does not either.
- `measureUnitFits`: a measure `null` goes only with a unit `null`; `distance` and `hours` need one of their words; `count` takes `null` only.
- These are keys, not texts: what people read comes from the catalog.

**Decided by default (a line each in docs/DECISIONS.md):**
- **ISO 10087 has no check digit**, although the design and the spec speak of one. Clause 4 of ISO 10087:2006 (the publisher's preview, https://cdn.standards.iteh.ai/samples/37497/3357c18839b24397910d1600fdf38aad/ISO-10087-2006.pdf) fills all 14 characters: 2 for the country, 3 for the maker, 5 for the serial number, 4 for month, year and model year; Article 3 of Regulation (EU) 2017/1 names the same five parts and no digit.
  Its name stays in the list, because TIP1 has it, and answers `none`: arithmetic is never invented. The form of the number is judged by the pack's pattern.
- A digit that does not fit is `wrong` only where the digit is compulsory: a European number would else be warned about nearly every time.
- Longer than 64 is refused, not cut: two units could else share one spelling. A search (`findUnits`) answers nothing for such a text.
- Readings: the limits of 12 and 6 digits; the words `km`, `mi` and `h`; an older reading that comes in late is stored and compared but never becomes the last; values of different measures are never compared, so a caller whose class changed its measure passes `last: null`.

**Existing code (builder rules 14 and 15 of autobuild/RULES.md: installed package, npm, GitHub; only MIT, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL; a copied file has its row in THIRD_PARTY.md; nothing from n8n).** The planner searched on 24 December 2026: nothing installed does it;
npm has `vin-check-digit` 1.0.1 (MIT, copyright 2026 Oil & Miles), `vin-iso3779-validator` 1.1.0 and `@lp-labs/vin-checksum` 0.1.0 (MIT); `cdigit` has other schemes. The package takes no dependency (its import test refuses one), so **copy the table, the weights and the
loop of `vin.js` of `vin-check-digit` 1.0.1** (`npm pack` into a new empty folder under the scratch directory; do not run it), adapted to the types above, with its copyright notice and licence name in the file, and one row in THIRD_PARTY.md: file, `https://www.npmjs.com/package/vin-check-digit`, the commit
`b4eb38fdad6c4cba094ee6db91cec1ccc189da68` (its `gitHead`), MIT, the changes. Do not search again. Comparing two decimals as text is a few lines of glue: follow `packages/stock/src/quantity.ts`.

## Rules

- Pure and browser-safe, only relative imports with `.ts`, erasable TypeScript, no `Date`.
- **Neutral words**: no industry's word in code, comments, strings or tests (list: autobuild/specs/TIP1/SPEC.md line 180; the short name of the 17-character number and the word for a ship's body are on it). Write "identification number". The source's name and address stand in THIRD_PARTY.md only.
- Every test file starts with `// @vitest-environment node`. No single case takes over 1.5 s when the file runs alone. Generated cases count their differences in a variable and have one `expect` per block, not one per case.
- For the reviewer: read the report's `Verify:` line and the gate's results; do not repeat the full `pnpm verify` or the browser suites.

## Done when

- `test/check-digit.test.ts` holds published numbers with their digit, among them `1M8GDM9AXKP042788` (`X`) and `11111111111111111` (`1`), one changed character that gives `wrong`, a number of another region that gives `none` with `expected`, a `7F…` that gives `wrong` and a `7A…` that gives `none`, 16 and 18 characters, each of `I`, `O`, `Q`, lower case with spaces and hyphens, and `iso10087` with `NL-HXAB7A33G506`
- a `describe` named `TIP9-K1 identifiers: 30,000 generated values`, in blocks by seed, with a last case `counted 30,000` that proves the total from a counter (seeded with `mulberry32`), finds 0 differences: 20,000 values built from pieces whose plain form is known by construction (`'ａ'` → `'A'`, `'²'` → `'2'`, `'ß'` → `'SS'`, `'e\u0301'` → `'É'`, blanks, signs, emoji → nothing), and 10,000 numbers of 17 characters against `test/reference-identifiers.ts`, a second, simple calculation that imports nothing and looks different (letters by their place in a text, the remainder by subtracting)
- the fixed case `'\u1100-\u1161'` gives `'\uac00'`; a property test: twice is once; 64 code points pass and 65 are refused; only letters and digits; no other error for any string, a lone surrogate included
- readings, fixed cases: no last one, higher, equal, equal with other zeros, lower, lower by the sixth decimal, higher but earlier, lower and earlier, values past 2^53, every refused form (`''`, `'-1'`, `'1,5'`, `'1e3'`, `'.5'`, `'5.'`, `'1 000'`, `'NaN'`, 13 digits, 7 decimals, a time with another offset); and `src/readings.ts` has none of `Number(`, `parseFloat`, `parseInt`, `toFixed`
- `node tools/db/ensure.mjs && pnpm vitest run packages/units` passes, your files in under 6 s together; the three source files call `pending` no more (`grep -nw pending` on them finds nothing; the gate asks the same)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `pnpm check:licences` exit 0
- one full `pnpm verify` (first `pg_ctlcluster 16 main start`; in the background, to its end) exits 0; the report has the line `Verify: exit 0`

## Out of scope

- Patterns of a pack (TIP1), locks, uniqueness and `identifier_taken`, storing readings, `no_measure` (S07a, TIP2), converting between units, any text shown to people.
