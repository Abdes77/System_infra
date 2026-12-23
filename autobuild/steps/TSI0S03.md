# TSI0S03 · Definitions, contents, limits

## Outcome

`defineAutomation` refuses a bad definition when the code starts, `checkContent` refuses a version that holds something it may not hold, and `mayAct` refuses an act that breaks a hard limit. These three are why a version "has no field for" what it must never change. The static check of texts "stops mistakes, no more" (design 5.1); the safety rests on `mayAct`.

## Read

- packages/automations/src/contract.ts, `src/define.ts`, `src/content.ts`, `src/limits.ts`
- docs/design/part-44.md lines 150 to 201 (sections 5.1 and 5.2)
- packages/automations/test/cases: `load.ts`, `starts.json` (`definitions`), `definitions.json`, `contents.json`, `acts.json`, and the runners `define`, `content`, `limits`

## Owns

- packages/automations: `src/define.ts`, `src/content.ts`, `src/limits.ts`, new `src/text.ts` (the checks of one text) and `src/currencies.ts`; `test/define.test.ts`, `test/content.test.ts`, `test/limits.test.ts`

## Do not change

- packages/automations/test/cases (the specification of this step), `src/contract.ts`, `src/index.ts`, `test/pure.test.ts`, every other file of `src` and `test`. When cases contradict the design: build everything else first, run every check, and then report **all** wrong cases at once, `STATUS: BLOCKED` and for each a line `Case wrong: <id>, <clause>, <why>`; never edit one, never bend the code to it.

## Rules

**Q44.102.** "`defineAutomation` throws on: a key of another form; no parts or more than 24; two parts with one key; a base that `checkContent` refuses; more than four figures; not exactly one figure that names the winner; no early figure, or one with `after` over 72 (unit tenant: 720); a limit whose `act` is not in `acts`; a number part without a finite range; a text part over 8,000 characters. The returned object is frozen." From Q44.104: also a `never` without `why` (empty or blanks), and a `never` whose value is `{ staff: true }`.
- Key: `^[a-z]+(\.[a-z_]+)+$`, at most 60 characters. Part key: `^[a-z][a-zA-Z0-9_]*$`, at most 60. `format`: a whole number from 1.
- Also refused, because the answer would be ambiguous: two limits with the same `code`, `act`, `fact` and `op` (the same code for another act, fact or op is allowed, P30), two figures with one `key`, more than two or repeated `quietEnds`, `min` over `max`, `decimals` not whole from 0 to 6, `maxChars` or `maxItems` not whole from 1 (`maxChars` at most 8,000 in `text` and `texts`), a choice without options, `after` not finite or not above 0, a fixed value the `op` cannot use (below).
- Returned is a deeply frozen copy; the caller's object stays as it was. The message names the automation's key and the first thing that is wrong.

**Q44.103.** "`checkContent` takes anything and never throws. It refuses an unknown part, a missing part, a value of another kind, a number outside its range or with more decimals, a choice not in the list, and a content over 64 KB. In texts it refuses, each with its own code: a link or `www.`, an e-mail address, a telephone number (seven digits or more, with the usual signs between), an amount of money (a number beside a currency sign or code), `{name}` that is not declared, a word with an underscore that is not in `toolNames`, `<`, `>`, three backticks, characters that cannot be seen, and direction marks. It answers all problems, not the first."

| Code | When |
| --- | --- |
| `not_an_object`, `too_large` | `part` is `''`; over 65,536 bytes of UTF-8 as JSON |
| `unknown_part`, `missing_part`, `wrong_kind` | only own members count; `__proto__` is an unknown part. NaN and infinite numbers are `wrong_kind` |
| `out_of_range`, `too_many_decimals`, `not_a_choice` | decimals: `Number(v.toFixed(decimals)) !== v` |
| `too_long`, `too_many_items` | characters are UTF-16 units (`length`) |
| `link` | any `scheme://`, `www.`, `mailto:`, `tel:`, and a bare domain ending in `.com .net .org .info .biz .eu .io .se .de .uk .co` |
| `email` | `something@something` |
| `phone` | seven or more digits with at most three of space, no-break space, `. - / ( ) +` between two of them (a date like 2026-12-23 falls under it: accepted) |
| `money` | a number beside (at most one space) a sign of `\p{Sc}`, `kr`, `eur`, `usd`, `gbp`, `sek`, `nok`, `dkk`, `chf` in any case, or an ISO 4217 code in capitals, before or after |
| `placeholder` | `{…}` whose inside is not exactly a declared name; every brace without its partner. In `texts` no name is declared |
| `tool_name` | a word of letters, digits and `_` with a `_` in it that is not in `toolNames`; the inside of a declared placeholder is left out |
| `markup` | `<`, `>` or three backticks |
| `invisible` | control characters except line feed and tab, format characters (`\p{Cf}`) that are no direction marks, U+2028, U+2029, variation selectors, Hangul fillers (115F, 1160, 3164, FFA0), U+034F, lone halves of surrogate pairs |
| `direction` | U+061C, 200E, 200F, 202A to 202E, 2066 to 2069 |

- Every text check looks at the text and at its NFKC form. `texts`: each item; one problem per part and code. Order: parts as declared, then unknown parts by code units; codes in the order of the table. A getter that throws, a proxy, a circular object or a `BigInt` gives a problem, never an exception.
- `ok: true` returns a new frozen content with the parts in the declared order. `src/currencies.ts` is the list of active ISO 4217 codes, written as a constant (no `Intl`).
- `differences(a, b)`: parts whose value differs (lists item by item), in the order of `a`; `TypeError` when the two do not have the same parts (plan P23).

**Q44.104.** "An act not in `acts` is `unknown_act`. Every limit of that act is looked at. A fact that is missing or of another type is `fact_missing`. A staff limit with no value yet does not refuse. When several refuse, the order is `never`, `output`, `most`. … `below` is `<`, `at_most` is `<=`; numbers are compared as numbers, money in minor units."
- `is`: fact and value of one type and equal (lists: same items, same order). `in`: the value is a list of texts, the fact a text in it or a list of texts all in it. `below`, `at_most`: both finite numbers. Only own members of `facts` and `values` count.
- Order with several: `never`, `fact_missing`, `output`, `most`; inside one, the order of the definition (plan P3). `code` is the limit's code; for `unknown_act` it is `unknown_act`.
- A staff value the `op` cannot use: `fact_missing` (P4). It never opens the act.

## Done when

- `node autobuild/steps/tsi0-checks.mjs tests cases/define.run cases/content.run cases/limits.run define content limits pure surface` passes (one vitest run of `packages/automations/test/<name>.test.ts`); every case unchanged
- `test/content.test.ts` holds, with `fast-check` (5.0.1, in the catalog; `seed` fixed and printed by a failure): for `fc.anything()` and for contents made from a definition, `checkContent` never throws; what it accepts it accepts again, unchanged; a forbidden piece put at a random place of an allowed text is always found
- `test/define.test.ts` and `test/limits.test.ts` hold: the definition of `starts.json` with one random fault put in throws; for random facts `mayAct` answers `ok` exactly when a second, plain evaluation in the test says that no limit refuses
- each `it` takes about 1 s at most alone. No regular expression backtracks: a test gives 200 ms (a sound one needs under 5) to 8,000 repeated characters of `a`, `1`, ` `, `{`, `_` or `.` (a test)
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0

The full `pnpm verify` is not run in this step (one at the end of the track, S08).

## For the reviewer

Do not run `pnpm verify`, whatever your prompt says: only the commands of "Done when". Look for a text that should be refused and passes (each code of the table, both forms of the text, list items), a value that makes `checkContent` throw, a definition that weakens a `never`, an act that passes a limit because a fact or a staff value is odd. Then for harmless texts that are refused: a base prompt of ordinary instructions must pass.

## Out of scope

- Which version runs (S04), counting touches and failures (S06), the value lists of staff (part 43).
