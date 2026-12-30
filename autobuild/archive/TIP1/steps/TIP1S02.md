# TIP1S02 · Words

## Outcome

An industry's words can be looked up in every form and language and put into a text, always with an answer. Track TIP8 starts as soon as this step is pushed. (Q48.102)

## Read

- packages/industry-packs/src/types.ts, src/lists.ts, src/testing.ts, src/index.ts (made by TIP1S01)
- autobuild/SPEC.md: Q48.102 and "The ten words and their neutral forms"

**What every step of this track must know.** `packages/industry-packs` (`@erp/industry-packs`) holds industry packs: data that gives a company its industry's words, classes and fields.
Nothing uses it yet. It is **pure**: no Node built-in, no input or output, no clock, no randomness; it may import `zod` and nothing else (not even another package of the workspace). Its
source loads in plain `node` (type stripping): no `enum`, no `namespace`, no parameter properties, no decorators; relative imports name the `.ts` file; JSON is imported with `with { type:
'json' }`; no `export *` in an `index.ts`. **Neutral words**: an industry's word (car, boat, tyre, workshop, dealer, bil, båt …) only in `packages/industry-packs/packs/` and
`packages/industry-packs/fixtures/`; in `src/` and in names of files, keys and types never. The check `no-crm-code` also refuses `deal`, `contact`, `company`, `companies` in `src/` as
identifier or in a string. **Two greps of the gate** over `packages/industry-packs/src`, comments included: none of `new RegExp`, `eval(`, `new Function`, `from 'node:`, `from '@erp/` may
stand anywhere in it (a regular expression is a literal of our own code). Every lookup by a key that a pack or a text brings goes through `Object.hasOwn` or a `Map`: `constructor`,
`toString` and `__proto__` are unknown keys like any other. No unit test asserts a time on the clock; where work must stay linear, count it or compare n with 4n with a wide margin. No text,
name or list is copied from a product. Money is in minor units with a currency. No tax rate is typed or guessed.

## Owns

- packages/industry-packs/src/words/{define,index,unit,resolve}.ts, test/words.test.ts, test/resolve.test.ts; one export line in src/index.ts; DECISIONS lines

## Do not change

- The types and lists of TIP1S01, except by adding; any file outside the package.

## Interfaces

```ts
defineWord(key: string, neutral: { en: WordForms; sv: WordForms }): WordDefinition   // src/words/define.ts; frozen { key, neutral }
export const unitWords = [defineWord('unit', …), …];        // src/words/unit.ts: one file per part that adds words
export const WORDS = wordTable([unitWords]);                // src/words/index.ts: one entry per part; frozen; WORD_KEYS are its keys
WORD_FORMS: readonly (FormName | CapName)[]                 // the ten names: one, many, a, the, theMany, oneCap, manyCap, aCap, theCap, theManyCap
wordsFor(pack: IndustryPack | null, language: string): Words
resolveWords(text: string, words: Words): string
wordsIn(text: string): WordUse[]                            // WordUse = { at: number; word: string; form: string; known: boolean }
```

- **`defineWord` answers its definition** and `index.ts` lists it. The spec writes `void`; a call for its side effect would be dropped by a bundler, because the package says `"sideEffects":
  false`. Other parts still add one file and one line. It throws a `TypeError` for a key that is not `^[a-z][a-z0-9_]{0,39}$`, a form that is empty, longer than 40 characters, has white
  space at an end, holds `$t(` or `{{`, or has a line break, a control character or a direction mark in it (U+0000 to U+001F, U+007F to U+009F, U+061C, U+200E, U+200F, U+2028, U+2029, U+202A
  to U+202E, U+2066 to U+2069). That judgement is one exported function, `wordFormFault(form): 'empty' | 'long' | 'placeholder' | 'format' | null`, which TIP1S05 uses too; `wordTable` throws
  for a key twice.
- **The ten words** (`one`, `many`, `a`, `the`, `theMany`), exactly:

| Word | English | Swedish |
| --- | --- | --- |
| `unit` | unit, units, a unit, the unit, the units | enhet, enheter, en enhet, enheten, enheterna |
| `seller` | seller, sellers, a seller, the seller, the sellers | säljare, säljare, en säljare, säljaren, säljarna |
| `buyer` | buyer, buyers, a buyer, the buyer, the buyers | köpare, köpare, en köpare, köparen, köparna |
| `owner` | owner, owners, an owner, the owner, the owners | ägare, ägare, en ägare, ägaren, ägarna |
| `branch` | branch, branches, a branch, the branch, the branches | filial, filialer, en filial, filialen, filialerna |
| `identifier` | serial number, serial numbers, a serial number, the serial number, the serial numbers | serienummer, serienummer, ett serienummer, serienumret, serienumren |
| `intake` | intake, intakes, an intake, the intake, the intakes | inleverans, inleveranser, en inleverans, inleveransen, inleveranserna |
| `usage` | usage, usages, a usage, the usage, the usages | användning, användningar, en användning, användningen, användningarna |
| `price` | price, prices, a price, the price, the prices | pris, priser, ett pris, priset, priserna |
| `equipment` | equipment, equipment, a piece of equipment, the equipment, the equipment | utrustning, utrustningar, en utrustning, utrustningen, utrustningarna |

- **`wordsFor` is total**: every word of `WORDS` with all ten forms, for any `language` text at all, also an empty or malformed one and for a pack no check has seen (`words` missing, a word
  with one form, a form that is no text or empty: that form counts as missing; a member is read only with `Object.hasOwn`). Never throws. Form by form the first that exists of: the pack's
  word in the language, the pack's in its base language (`sv` for `sv-FI`), the neutral word in the language, in the base language, the pack's in English, the neutral in English. (The spec
  says "to the neutral word of that language, then to English"; the pack's English is nearer than the neutral one.) The answer is frozen; words nobody defined are left out.
- **`…Cap`** is the form with its first character (code point, not UTF-16 unit) in upper case by the rule of the language **the form came from**: `toLocaleUpperCase(language)`, and
  `toUpperCase()` when the runtime refuses the language tag. The rest is unchanged (Turkish `i` gives `İ`; a digit stays). When upper-casing gives more than one character (`ß`), only the
  first stays a capital.
- **`resolveWords`** replaces each `$t(words:<word>.<form>)` whose word and form are known (`Object.hasOwn`: `$t(words:constructor.name)`, `$t(words:__proto__.one)` and
  `$t(words:unit.toString)` are unknown) with the form, in one pass from start to end, and **never looks at what it put in** (a form that contains `$t(words:…)`, `$&` or `$1` comes out as it
  is: build the result from pieces or use a function as replacer, never a replacement text). Every other text, an unknown word or a broken placeholder included, stays character for
  character.
- **`wordsIn`** lists every place that begins `$t(words:`, in order: `at` is its index, what follows up to the next `)` is cut at its first dot into `word` and `form` (no dot: `form` is
  `''`; no `)`: the rest of the text), `known` says that `resolveWords` would replace it. TIP8 refuses at publishing what is not known.
- Both take time linear in the length of the text, also for 100,000 times `$t(words:` without a closing bracket. A regular expression, if you use one, is a literal.

**Tests.** `words.test.ts`: the table above compared literally; property tests (fast-check) over random packs built with every combination of missing words, languages and forms, in `en`,
`sv` and `de` (the pack has it, the neutral words do not): every word, every form, a non-empty text, and equal to a second, naive implementation written in the test; the fallback order with
one case each step; `Cap` in `en`, `sv` (`ägare` → `Ägare`), `tr`, and for a tag the runtime refuses. `resolve.test.ts`: one and several placeholders, unknown word, unknown form, broken
ones; the result of a form that holds a placeholder; `$&`; property: a text without `$t(words:` is unchanged, and `resolveWords` leaves exactly the uses with `known: false`; the names
`constructor`, `toString`, `__proto__` as word and as form; the linear case: work for n and 4n placeholders without a bracket, counted (for example the calls of a wrapped `indexOf`, or a
counter the function takes only in the test) or compared with a wide margin, never a limit in milliseconds.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- Print this step's own checks and repair until they pass; those that read your report or the log come last: `node -e "for(const c of
  require('./autobuild/plan.json').steps.find(s=>s.id==='TIP1S02').checks)console.log(c.cmd||c)"`
- **Full verify, last.** It takes 20 to 30 minutes and the gate does not run it for this step; it reads your report line and the last line of this step's own log. In the background: `mkdir
  -p .tmp && rm -f .tmp/tip1s02-verify.log && nohup sh -c 'pnpm verify; echo "TIP1S02 verify exit $?"' > .tmp/tip1s02-verify.log 2>&1 &`, then wait with calls under ten minutes, repeated
  until the last line is there: `timeout 540 sh -c 'until tail -n 1 .tmp/tip1s02-verify.log | grep -q "^TIP1S02 verify exit "; do sleep 10; done'`. Change nothing meanwhile. Only when it is
  `TIP1S02 verify exit 0`, write `Verify: exit 0` on a line of its own in the report, and `Verify time: <seconds> s`. Never write that log by hand.
- **When it fails.** A failing test of this track: repair the code, then run it again. A failing test elsewhere: run its file alone. If it passes alone, **one second full run at most, never
  until green**; if it fails alone, or the second run fails too, report `STATUS: BLOCKED`. In every case the test's name, its error and both results stand under `For the chain session:` in
  the report as a finding with an id `TIP1-F02-1`, `-2` … (a test that fails now and then is a finding for the keeper). Never a skip, a retry, a raised limit or timeout, a loosened test or
  check.
- Under `autobuild/` write only `autobuild/reports/TIP1S02.md`. A line `Rule 14:` in it says what was searched and used (or "nothing generic, no search").
- Decisions go into `docs/DECISIONS.md` under `## Final build, track TIP1` at the end of that section, one line each, starting `- TIP1S02:`; also every choice no brief settles.
- Test titles named here are the text of the `it`, not of its `describe`; counts are minimums. `await fc.assert(...)` (the lint refuses it without `await`).
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks.

## Done when

- both test files pass, nothing skipped, titles starting `forms:` (1), `total:` (3), `fallback:` (6), `capital:` (4), `resolve:` (9), `uses:` (4), `linear:` (1)
- `packages/industry-packs/src/index.ts` exports `defineWord, wordFormFault, wordsFor, resolveWords, wordsIn, WORDS, WORD_KEYS, WORD_FORMS` and the types; the browser bundle builds
- the report has a line `For TIP8:` with the signatures as built, `WordUse` included
- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)

## Out of scope

- Judging a pack's words (TIP1S05); putting words into layers (TIP8) or the app (TIP11); words of other parts; plural rules beyond the five forms.
