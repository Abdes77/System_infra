# TIMPKS07 · The fourteen transforms

## Outcome

Each transform turns one text into one value of the declared shape, or into one issue code, for any text at
all. This is where a wrong amount, day or phone number would be made silently, so every rule is fixed here
and pinned by cases. (Q40.7, first half)

## Read

- docs/design/part-40.md 14.3: `Transform`, "Applying it"
- autobuild/steps/TIMPKS03.md, "Rules" R7, R9 to R12; autobuild/steps/TIMPKS06.md, P5
- packages/intake/src/types.ts, src/shapes.ts, src/date-format.ts, src/headers.ts (`normalizeHeader`)
- packages/money/src/rates.ts (`roundHalfAway`), packages/server/src/inbox/leads-resolve.ts lines 60 to 83,
  packages/records/src/model/values.ts lines 66 to 130 (what the record store accepts later)

## Owns

- packages/intake/src/transforms.ts; src/shapes.ts (only additions both sides need); test/transforms-run.ts,
  test/transforms.test.ts, test/transforms.node.test.ts; docs/DECISIONS.md (added lines)
- only if a package fits better than what is installed (builder rule 14): its lines in packages/intake/package.json,
  pnpm-workspace.yaml, pnpm-lock.yaml (`pnpm install`), tools/checks/pins.mjs and the list in test/imports.test.ts, with
  version, licence and reason under `Used:` in the report and in docs/DECISIONS.md

## Do not change

- packages/intake/test/fixtures/**, test/score.ts, every earlier test; src/detect.ts, src/headers.ts, src/plan.ts.

## Interfaces

`src/transforms.ts`, internal (TIMPKS08 calls it; nothing is added to `src/index.ts`):

```ts
export interface TransformContext { defaultCountry?: string; defaultCurrency?: string; currencyCell?: string | null }
export type TransformResult = { value: IntakeValue } | { issue: RowIssue['code']; text: string } | null;   // null: no value
export function applyTransform(transform: Transform, text: string, context: TransformContext): TransformResult;
```

`text` is the issue's text, uncut (TIMPKS08 cuts it). An unknown `kind` gives `null`.

## Rules

- **T1** The text is trimmed; blank gives `null`, never an issue. Inner white space is kept. Every length check comes
  before a pattern (R4), and every pattern is linear. The rules never read a clock, the process's zone or locale.
- **T2 text**: longer than `maxLength` (UTF-16 units) is `too_long`, not cut. **name_part**: `Berg, Anna` splits at the first
  comma (last, first). Otherwise the last word is the last name, with the particles before it (`von van der den
  de da di la af du`, any case, when at least one word stays in front); the rest is the first name. One word is a
  first name, and `last` gives `null`.
- **T3 email**: lower case, at most 254, the pattern of R6; the same answers as `normalizeEmailKey`. **url**: with
  no scheme `https://` is put in front; no white space, at most 2,000, `new URL` accepts it, `http:` or `https:` only, a
  host with a dot; the value is the text, not the re-written address. Else `invalid_url`.
- **T4 phone**: at most 40 characters; a leading `00` is `+`; `parsePhoneNumberFromString` with `transform.defaultCountry`,
  else the context's; only `isValid()`; the value is E.164. An international number gets the same answer as
  `normalizePhoneKey`. No country and no `+`: `invalid_phone`.
- **T5 number**: `readDecimal` with the transform's signs; `invalid_number`; a value beyond ±9,007,199,254,740,991 is
  `out_of_range`; −0 is 0. A cell without any grouping reads also when `thousands` is set.
- **T6 money, the currency.** The plan's word is `fixed`, or the currency cell (an ISO code in any case or a sign with one
  meaning). A mark in the amount must agree with it: one that clearly means another currency (an ISO code, `€`, `£`),
  or a sign several currencies use (`$`, `kr`, `¥`) that does not allow it, is **`unknown_currency`, never a silent choice**:
  `€100` with `USD` in the currency cell, `€100` under `fixed: 'SEK'`. Only when the currency cell is empty does a clear mark
  decide by itself, and without one `context.defaultCurrency` (which such a sign must allow). No currency, or a code that is
  none, is `unknown_currency` too; its text is the currency cell's when that was wrong, else the amount's.
- **T7 money, the amount.** Digits to `BigInt`, minor units by `currencyDigits`, `roundHalfAway`: no floating point
  anywhere. `invalid_money` when it does not read, `out_of_range` beyond the safe integers. Brackets and a leading
  minus are negative.
- **T8 dates, reading** (shared by T9 and T10). `isDateFormat(format)` first (a bad pattern gives `invalid_date`, no throw
  and nothing on the console). The cell is at most 64 characters. If the pattern has a time, an own offset and
  a fraction of a second at the end are taken off first and used later. Month words go through
  `canonicalMonths`, and with `MMM` or `MMMM` in the pattern the text must then hold one of the twelve short forms as a word,
  else `invalid_date`: `date-fns` reads one letter (`5 M 2024` as March, `5 J 2024` as January; both pinned). Then `parse(text, format, 1 January 2000 UTC, { in: utc, locale: enUS })`. A year under 1000 or over
  9999 is refused, so `yyyy` never reads `24` (`date-fns` would say year 24); `yy` is 1950 to 2049.
- **T9 date**: `YYYY-MM-DD` as written in the cell; a time and an offset change nothing.
- **T10 dateTime**: a wall time and `zone`, or the cell's own offset (at most ±14:00), become an instant,
  `toISOString()`. With `z(t) = tzOffset(zone, t)` in minutes, `before` its value a day before the wall time read as
  UTC and `after` a day later: take `wall − before` if `z` there is `before`, else `wall − after` if `z` there is `after`,
  else `wall − before`. So a time that occurs twice is the first of the two, and a time the clock skips moves on by
  the gap. Pinned: Stockholm 2024-10-27 02:30 → 00:30Z; Stockholm 2024-03-31 02:30 → 01:30Z; New York
  2024-11-03 01:30 → 05:30Z; New York 2024-03-10 02:30 → 07:30Z; Apia 2011-12-30 10:00 → 20:00Z. A zone that is not
  `isTimeZone` gives `invalid_date`. A pattern without a time means midnight.
- **T11 boolean**: compared trimmed and in lower case with the two lists; in neither or in both: `invalid_boolean`.
- **T12 choice, finding the key** (`findOption(map, text)`): first the key that is exactly the text; then the keys whose
  `normalizeHeader` form equals the text's and is not empty: if all of them mean the same option it is that one,
  else none (`C`, `C#` and `C++` have one normalized form and must not become one option). Own properties only
  (`Object.hasOwn`, `Object.entries`): the texts `constructor` and `__proto__` are just texts. A map of 2,000 entries is
  indexed once per transform (a `WeakMap` on the transform object).
- **T13 choice and multiChoice, `other`**: `new` gives `{ newOption: text }` (over 200 characters: `too_long`), `empty` gives
  nothing for it, `error` is `unknown_option`. `multiChoice` splits, trims, drops empty pieces and repeats, and answers
  `null` when none is left; one piece with an issue is the issue of the whole field (its text is the piece): half a
  list is not imported as if it were whole.
- **T14 reference** `{ reference: { object, key: text } }`; **user** by `sourceId` the text, by `email` as T3 (`invalid_email`).

**Decisions to write:** one line each for T2's names, T5's range, T6 (a clear other mark is an issue, for `fixed` too), T10's two
rules, T12, T13's whole list, and T8's reading of two-digit years under `yyyy`.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- **Order of proof.** First this step's own checks, repaired until they pass. Print them (do not open the long
  autobuild/plan.json, never edit it); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPKS07').checks)console.log(c.cmd||c)"`
  Then the full verify, last and once. After its `exit 0` repeat nothing it contains.
- **Full verify.** `pnpm verify` takes 20 to 25 minutes here and the gate does not run it for this step. In the
  background: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpk-verify.log 2>&1 &` and wait with
  calls under ten minutes, repeated until the last line is there:
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpk-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when that line is `exit 0`, write `Verify: exit 0` on a line of its own in your report, and
  `Verify time: <seconds> s`. A failing test of this package: repair the code. A failing test elsewhere: run its file alone; if it passes, start the full verify
  again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised
  limit or timeout, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPKS07.md`; other files there belong to other tracks.
- Test titles named here are the text of the `it`, not of its `describe`; the counts are minimums.
- Decisions go at the very end of `docs/DECISIONS.md` under `## Final build, track TIMPK`, one line each, starting
  `- TIMPKS07:`. A choice you make that no brief settles gets such a line too.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's
  checks. TIMPKS10 and TIMPKS11 run the full verify on what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `transforms.test.ts` and `transforms.node.test.ts` run the same cases in both environments: at least 120 tests whose
  titles start with the kind (`money: …`, `dateTime: …`), at least 3 per kind, 20 for `money` (6 of them T6's
  agreeing and disagreeing marks), 14 for `date` (one-letter months among them), 12 each for `dateTime` and `phone`, 10 for `number`; currencies with 0, 2 and 3 digits; exact halves of both signs
- the same tests pass with `TZ=America/Sao_Paulo` and `TZ=Pacific/Apia` in front of the command
- the email and phone cases hold every text of the normalizing tests in packages/server/test/inbox that names
  `normalizeEmailKey` or `normalizePhoneKey` (find them with grep), with the same answers

## Out of scope

- Rows, columns, joining, `onError`, cutting the issue text (TIMPKS08).
