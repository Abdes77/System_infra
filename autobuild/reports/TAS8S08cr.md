STATUS: DONE

# TAS8S08cr: the permit: `readPermit`, `namesIn`, `resolveName`, `resolvePerson`

Verify: exit 0 in 2193 s

## Done when

- `pnpm test packages/server/test/assistant packages/i18n/test/i18n.test.ts`: `Test Files 14 passed (14)`,
  `Tests 468 passed (468)`.
- The table of sentences and tests: below.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (41.8 s, 7.2 s,
  135.8 s).
- One full `pnpm verify`, log `.tmp/verify-TAS8S08cr.log`: `verify: ok in 2193.3 s`, exit 0. That is 37
  minutes, longer than the 20 to 27 the brief expects. **After it** a few assertions were added to
  `permit.test.ts` (see "Trials"); no product code changed. The test command and the three phases
  above were run again after that; the full verify was not.

## What was built

- `packages/server/src/assistant/permit.ts` (pure): `PermitAnswer`, `nameKey`, `namesIn`, `readPermit`.
- `packages/server/src/assistant/resolve.ts`: `resolveName`, `resolvePerson`, `resolveNames`.
- Exports in `assistant/index.ts`; `assistant:words.this`, `.filler` and `.minus` in both catalogs and
  the test language; three lines in `docs/DECISIONS.md`.

## Each sentence and its test

`permit.test.ts`, unless `resolve` is named.

| Sentence | Test |
|---|---|
| One bad piece drops its whole change, never the field alone; without a change left: null | "drops the whole change for one bad piece, never the field alone, and keeps the others"; "is null without a change left, ..." |
| 1. No typed part: null | "needs a typed part" |
| 1. More than 1,000 characters: null | "reads 1,000 characters in all and not 1,001" |
| 1. Every piece stands literally | "takes a piece literally" |
| 1. In one typed part | "does not join two typed parts" |
| 1. As whole words, "Bo" not in "Bosch" | "takes whole words: ..." (11 cases); "takes a record name as whole words, with or without the s of possession" |
| 2. A type stands in the message and names one type | "stands in the message and is a name of one type, in any language" (Swedish too) |
| 2. A create needs it | "is needed for a create, which names no record, ..." |
| 2. An update without a type: `one` in exactly one readable type, `none` in all others; unclear or missing drops | "may be left out for a record that is the only one of its name in all types" (two types sharing a name; a type only readable) |
| 2. That type may be updated | "must be one the user may update" |
| 2. The message holds a type name the model left out | "is not left out when the message names a type"; "leaves out no type in the message, but a field may be called like one"; "takes the longer of two names of types" |
| 2. Or one that is not the type of the record found | "is not another one than that of the record found" |
| 3. Exactly one record, case and outer spaces aside | "is exactly one with that name, case and outer spaces aside"; `resolve`: "finds the one record with that label, ..." |
| 3. `this` is the open record, by a word for "this" | "is the open one for a word for "this""; "is the open one only with its own type" |
| 3. Or when every word is accounted for | "is the open one for "set status to Lost"" |
| 3. A word left over drops it (Bosch open, Acme named) | "is never the open one while a word is left over: ..."; "is not the open one when the left word is passed off as a value" |
| 4. A writable field, named once | "go to a writable field, ..."; "go to a field once" |
| 4. Text and long text as they stand | "are text as it stands" |
| 4. A choice by the label of exactly one option | "are the label of exactly one option" |
| 4. A reference or person that is `one` | "are a record or person whose name is one" |
| 4. A date only as `YYYY-MM-DD` | "are a date only as YYYY-MM-DD" |
| 4. Email, URL, telephone as `normalizeValue` | "are an email, address or telephone number as the record store takes them, and whole" |
| 4. Every other type: dropped | "are of no other type" |
| 5. The piece touches nothing, nor a group across a space | "does not find "5" in ..." (every example of the brief); "does not find "5" beside ..." |
| 5. "1,000" and "1.000" have two readings | "has no reading, or more than one, for ..." |
| 5. An amount needs a currency: a code or an unambiguous sign | "reads ..."; "drops an amount without a currency", "with a sign or word of several", "with two"; "knows only signs that stand for one currency" |
| 5. Minor units; more decimals than the currency has | "reads ..." (JPY, KWD); "drops an amount with more decimals than it has" |

`resolve.test.ts` runs on a real tenant: one, none, two equal, "Bo" with "Bosch", 50 and 51 rows, a
next page, 200 and 201 characters, no label field, a hidden one, a type and a single record the role
cannot read, a store that throws, 19 and 20 people, 200 and 201 names. The next page, the throwing
store and the label field cases change one part of the real context.

## Trials

24 rules were taken out of `permit.ts` one at a time, after the full verify. 21 failed a test at once.
Three did not (a value whose field is not named, a second currency after an amount, a field twice in a
create), so assertions were added for them, and all three trials then failed. The file has the same
checksum before and after.

## Existing code (rules 14 and 15)

- Looked at for numbers and amounts, on the npm registry (name, licence and date only): `parse-money`
  (MIT, last change 2022), `parse-decimal-number` (MIT, 2022), `numeral` (MIT, 2022),
  `currency-symbol-map` (BSD-2, 2022). None used: the permit must refuse what has two readings, and
  parsers of this kind are made to pick one. The reading is two regular expressions.
- Reused: `normalizeValue`, `currencyDigits`, `isCurrency`, `listPeople`, `ctx.store.list`,
  `assistantText`. Nothing copied, no dependency added.

## Deviations

All go the stricter way: they ask where the brief's sentences alone would allow a save.

- A word of the message is good for one piece of a change; creates share no value ("create company Acme"
  listed ten times: none); one field of one record in two changes: both dropped. So "create contacts Anna
  and Bo at Acme" is asked.
- "this" before an unknown word ("this week") is not the open record. Without a word for "this", a
  value other than a choice needs its field's name in the message.
- A number before an unknown word ("5 million", "5 kg", "5 and a half") or after "minus" is dropped. The
  filler list is English only, so "50 och ..." is asked.
- The rule on type names also holds for changes with a type; there a field the change uses may be
  called like a type ("create deal Attic with company Acme").
- A record name that is also a field's name of its type, or a filler word, is dropped.
- `resolveName` answers `unclear` for a type the user may not read.

Consequences of the brief as written, for KAS11 in TAS1: "to 50." and "to 50, and" are asked, because a
separator touches the number (spoken text often ends in a full stop); so is "set Roof's company to Acme"
without a type, because "company" names a type. Codes count in capitals only ("5000 sek" is asked), and
`£`, `¥`, `₩` count as signs of several currencies.

**Known limit:** the code sees only the typed parts, not what stands between them. "5" typed with "000"
pasted straight after it reads as 5. TAS1 must not hand over a part that ends where other text is glued
to it (comment at `typed` in `PermitWords`). Also, as the brief's rules allow it, a model that points at
"Acme" in "Acme Nordic" gets Acme when such a record exists.

Skipped: nothing. No screen was built or left out.
