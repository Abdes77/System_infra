# TIP1S16 · Finish of the words

## Outcome

The words of TIP1S02 hold for every language a pack can bring: a form is never longer than its limit, never invisible and never broken text; its capital follows the language; a language tag
finds its words however it is written. (Q48.102)

## Read

- packages/industry-packs/src/words/define.ts, resolve.ts, index.ts: all; test/words.test.ts, test/resolve.test.ts (all made by TIP1S02); src/types.ts: `WordForms`, `WordView`
- docs/DECISIONS.md: the lines `- TIP1S02:`; autobuild/reports/TIP1S02.md and TIP1S02.review.md: the deviations and what was found

**What every step of this track must know.** `packages/industry-packs` (`@erp/industry-packs`) holds industry packs: data that gives a company its industry's words, classes and fields.
Nothing uses it yet. It is **pure**: no Node built-in, no input or output, no clock, no randomness; it may import `zod` and nothing else (not even another package of the workspace). Its
source loads in plain `node` (type stripping): no `enum`, no `namespace`, no parameter properties, no decorators; relative imports name the `.ts` file; JSON is imported with `with { type:
'json' }`; no `export *` in an `index.ts`. **Neutral words**: an industry's word (car, boat, tyre, workshop, dealer, bil, båt …) only in `packages/industry-packs/packs/` and
`packages/industry-packs/fixtures/`; in `src/` and in names of files, keys and types never. The check `no-crm-code` also refuses `deal`, `contact`, `company`, `companies` in `src/` as
identifier or in a string. **Two greps of the gate** over `packages/industry-packs/src`, comments included: none of `RegExp(`, `new RegExp`, `eval(`, `new Function`, `from 'node:`, `from
'@erp/` may stand anywhere in it (a regular expression is a literal of our own code). Every lookup by a key that a pack or a text brings goes through `Object.hasOwn` or a `Map`:
`constructor`, `toString` and `__proto__` are unknown keys like any other. No unit test asserts a time on the clock; where work must stay linear, count it or compare n with 4n with a wide
margin. No text, name or list is copied from a product. Money is in minor units with a currency. No tax rate is typed or guessed.

## Owns

- packages/industry-packs/src/words/{define,resolve,capital}.ts (`capital.ts` is new: `define.ts` needs the rule too, and `resolve.ts` already imports from it by way of `index.ts`),
  test/words.test.ts, test/resolve.test.ts; DECISIONS lines

## Do not change

- The names and signatures of what TIP1S02 exports (track TIP8 builds on them) and the ten words; src/index.ts, test/lists.test.ts; any file outside the package. **No test of TIP1S02 is
  taken out**; only what is named below as changed is corrected, and the report says which.

## Interfaces

An independent reader ran the built code; each point below was shown by a run. **Check each against the code and change only what does not hold yet**; the tests with the titles below stand
in every case. Say under `Words:` in the report what held and what was changed.

```ts
hasControlSign(text: string): boolean              // src/words/define.ts, not exported from index.ts; TIP1S05 uses it for longer texts
wordFormFault(form: string): WordFormFault         // as before: 'empty' | 'long' | 'placeholder' | 'format' | null, the first in this order
capital(form: string, language: string): string    // src/words/capital.ts: the form with a capital first letter, by the rules below
```

- **`finish control:` (4)** `hasControlSign` is true for a text of any length that holds a control character, a line break, a direction mark or **a lone surrogate**: U+0000 to U+001F, U+007F
  to U+009F, U+061C, U+200E, U+200F, U+2028, U+2029, U+202A to U+202E, U+2066 to U+2069, and `\p{Cs}` (with the flag `u` it means only a surrogate without its partner). `wordFormFault` asks
  it, so that the list stands once, and says `format`; that a lone surrogate is refused is new. Cases: each sign and the neighbours of each range; a clean text of 600 characters with `å` and
  an emoji; `wordFormFault` gives `format` for each sign **between two letters**; a high and a low lone surrogate at the start, in the middle and at the end, and a whole pair, which is good.
- **`finish empty:` (2)** A form that shows nothing is `empty`: at least one `\p{L}` or `\p{N}` that is not `\p{Default_Ignorable_Code_Point}` must be in it (marks, signs and white space
  alone do not count). Alone each of these is `empty`: U+200B, U+00AD, U+2060, U+3164, U+2800, U+0301, U+E0041, a lone surrogate, white space, `$`, `{{`. Good stay `7`, `a` with U+0301, a
  Persian word with U+200C inside. Two lines of the test `define: the fault of a form` change with it: white space alone was `format` and `$` was good.
- **`finish long:` (2)** A form is `long` when it **or its form with a capital** has more than `PACK_LIMITS.wordForm` characters, so the limit holds for all ten forms (TIP8 counts 40 for
  each word against the 200 of a text, and a published text could fail to open). `wordFormFault` knows no language: it takes the longest over the plain rule and the languages with a rule of
  their own. `ß` and `ŉ` with 39 letters are `long`, with 38 good; `ΐ` with 38 is `long`, with 37 good. The quick answer for a huge text stays. `finish long:` also proves over random good
  forms and the languages en, de, el, nl, tr, az, lt, ka that no form of `wordsFor` has more than 40 characters.
- **`finish capital:` (6)** The rule of `capital`, by the first part of the tag in lower case. (a) Only `tr`, `az` and `lt` pass their language to `toLocaleUpperCase` and
  `toLocaleLowerCase`; every other language uses the plain rule, because the runtime's Greek rule takes the accent away: `όχημα` gives `Όχημα`. (b) A letter whose capital lies in U+1C90 to
  U+1CBF stays as it is (Georgian writes no capital at the start of a word). (c) In `nl` a leading `ij` gives `IJ` (`ijszeiler`, `IJszeiler`; also for `nl-BE`; in `de` it is `Ij`). (d) The
  digraph letters `ǆ`, `ǉ`, `ǌ`, `ǳ` give their title-case letters `ǅ`, `ǈ`, `ǋ`, `ǲ` (written as `\u` escapes), and a title-case letter stays. (e) Several characters: only the first stays a
  capital, as before (`ß` gives `Ss`). (f) `ilan` gives `İlan` in `tr`, `tr-TR`, `TR` and `az`, and `Ilan` in every other language and for a tag the runtime refuses. The second
  implementation in the test of TIP1S02 follows the same rules, written its own way.
- **`finish language:` (5)** `wordsFor` compares tags **without case** and drops **one part at a time from the end**: for `zh-Hant-TW` it looks for `zh-Hant-TW`, `zh-Hant`, `zh`. The order
  stays that of TIP1S02 (its test `fallback: then the neutral word in the language, before the English of the pack` stays as it is): the pack's word along these tags, the neutral word along
  these tags, the pack's English, the neutral English. A tag written exactly so wins; else the first of the pack's own keys that is equal without case. The capital follows the tag the form
  was found under. Cases: `zh-Hant-TW` with each of the three given, then with English only, then with nothing; `SV` and `sv-fi` for the pack's `sv-FI`; two tags of a pack that differ only
  in case. It still never throws, also for a pack whose keys cannot be read, and only the first 100 characters of `language` are looked at, so that a text of a million hyphens ends at once.
- **`finish space:` (3)** i18next in the browser takes white space after the bracket away and resolves `$t( words:unit.one)`; ours does not, so the two would show different texts.
  **`wordsIn` also lists `$t(` + white space (`\s`) + `words:`**, with `at` on its `$`, word and form as always, and `known` **false**; `resolveWords` leaves it character for character. TIP8
  then refuses it at publishing. Cases with a space, a line break and U+00A0; one with a good placeholder inside; `$t(words: unit.one)` stays an unknown word. The property in `uses: known
  says what resolveWords replaces` compares then with "the text changed" and no longer with how it begins.
- **`finish linear:` (3)** `wordsIn` and `resolveWords` read the text in linear time, also for 100,000 times `$t(words:` without a closing bracket, with one bracket at the very end, and for
  `$t(` followed by white space many times over. So the places of the next `)` and the next `.` are kept and searched again only when passed, white space is read once from each `$t(`, a word
  or form longer than 40 characters is unknown without a lookup, and no regular expression runs over the rest of the text from every place. Measured by the **characters read** for n and 4n
  places (a wrapped `indexOf` adds the distance it searched, not 1 for each call), or by the time compared with a wide margin (4n at most 8 times n, n at least 25,000), never a limit in
  milliseconds.
- **`finish nested:` (3)** `$t(words:$t(words:unit.one)` gives `$t(words:unit` and `$t(words:$t(words:unit.one).many)` gives `$t(words:unit.many)` (with the neutral words in English); and as
  a property over random texts made of pieces of placeholders, white space among them: `resolveWords(text, words)` equals the text with each use of `wordsIn(text)` that is `known` cut out at
  its `at` and its form put in, and nothing else changed, judged from the uses of the **input**, never by `wordsIn` of the output.
- **docs/DECISIONS.md**: new lines `- TIP1S16:` that say which line of TIP1S02 they replace (tags were compared exactly and only the base language was tried; white space alone was `format`;
  the capital was made by the rule of every language); **the old lines are not edited**.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- Print this step's own checks and repair until they pass; those that read your report or the log come last: `node -e "for(const c of
  require('./autobuild/plan.json').steps.find(s=>s.id==='TIP1S16').checks)console.log(c.cmd||c)"`
- **Full verify, last.** It takes 20 to 60 minutes in this container and the gate does not run it for this step; it reads your report line and the last line of this step's own log. In the
  background: `mkdir -p .tmp && rm -f .tmp/tip1s16-verify.log && nohup sh -c 'pnpm verify; echo "TIP1S16 verify exit $?"' > .tmp/tip1s16-verify.log 2>&1 &`, then wait with calls under ten
  minutes, repeated until the last line is there: `timeout 540 sh -c 'until tail -n 1 .tmp/tip1s16-verify.log | grep -q "^TIP1S16 verify exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when it is `TIP1S16 verify exit 0`, write `Verify: exit 0` on a line of its own in the report, and `Verify time: <seconds> s`. Never write that log by hand.
- **When it fails.** A failing test of this track: repair the code, then run it again. A failing test elsewhere: run its file alone. If it passes alone, **one second full run at most, never
  until green**; if it fails alone, or the second run fails too, report `STATUS: BLOCKED`. **One cause is known**: `packages/db/test/id/id.test.ts` sets the clock to the year 2103; a red
  only in a test that compares ids or their times, green alone, comes from it: record it with this cause and run once more (that is the second run). In every case the test's name, its error
  and both results stand under `For the chain session:` in the report as a finding with an id `TIP1-F16-1`, `-2` … (a test that fails now and then is a finding for the keeper). Never a skip,
  a retry, a raised limit or timeout, a loosened test or check.
- Under `autobuild/` write only `autobuild/reports/TIP1S16.md`. A line `Rule 14:` in it says what was searched and used (or "nothing generic, no search").
- Decisions go into `docs/DECISIONS.md` under `## Final build, track TIP1` at the end of that section, one line each, starting `- TIP1S16:`; also every choice no brief settles.
- Test titles named here are the text of the `it`, not of its `describe`; counts are minimums. `await fc.assert(...)` (the lint refuses it without `await`).
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks.

## Done when

- both test files pass, nothing skipped: the titles of TIP1S02 `forms:` (1), `define:` (3), `total:` (4), `fallback:` (6), `capital:` (4), `resolve:` (10), `uses:` (4), `linear:` (1), and in
  the same two files `finish control:` (4), `finish empty:` (2), `finish long:` (2), `finish capital:` (6), `finish language:` (5), `finish space:` (3), `finish linear:` (3), `finish
  nested:` (3)
- the package exports what it did before; the browser bundle builds
- the report has the lines `Words:` and `For TIP8:` (what changed for it: 40 holds for all ten forms, a spaced placeholder is listed and unknown, how tags are compared)
- docs/DECISIONS.md has the lines `- TIP1S16:`
- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)

## Out of scope

- The check of a whole pack (TIP1S05), more languages for the neutral words, publishing (TIP8).
