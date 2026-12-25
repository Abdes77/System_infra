# TPO9S06a: Reading any document

## Gate

`node autobuild/steps/tpo9-checks.mjs step TPO9S06a` (your test files with their least number of tests, the exact exports, answers the plan fixed, a line in `docs/DECISIONS.md`), then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Run them before you report. The tests of the whole package stay under 20 s; the report says `Package tests: <n> s`. Never a raised timeout, a skip or a retry.
No full `pnpm verify` in this step: TPO9S02 and TPO9S10 run it for the track.

## Outcome

Whatever is handed in as a document is read without an exception into one that can be trusted in form, or named as malformed; and the signs, phone numbers and mail addresses of a text are found. TPO9S06b judges with both.

## Read

- `autobuild/steps/TPO9-DEFINITIONS.md` (rules 1 to 7)
- `packages/posts/src/doc.ts` (`PostDoc`), `src/finders.ts`, `src/index.ts`

## Owns

`packages/posts/**`; `docs/DECISIONS.md`.

## Do not change

- `autobuild/` but your own report; `packages/posts/test/walk/`, `packages/posts/test/x-weights.json` (three wire tracks build on what they hold); every other package; `docs/design/`, `docs/REQUIREMENTS.md`, `docs/plan/`, `CLAUDE.md`, `tools/verify.mjs`, `vitest.config.ts`, `biome.json`, `tsconfig.base.json`. An edit there is undone and the attempt fails.

## Rules here

- `src` is pure: relative imports with `.ts`, no Node built-in, no `@erp/` package, no clock, chance, network or changing module state; `Date` only in `src/time.ts`. `test/pure.test.ts` and the rule `posts-core` hold it. Erasable TypeScript only (plain `node` runs it). Every test file begins with `// @vitest-environment node`.
- The words `company`, `contact`, `deal` stand in no identifier and no string of `src` (`no-crm-code`); comments may have them.
- A type may only grow by an optional member or a new value, with a line in `docs/DECISIONS.md`; three tracks build on them.
- Your exports go into `src/index.ts` and `test/surface.test.ts`: exactly those named here. New lines of `docs/DECISIONS.md` go at its end, each beginning `- TPO9S06a: `.
- Written by hand, no package: the work must be bounded for any input, and `libphonenumber-js` needs a country nobody can give here.
- Nothing is added to the entry `src/index.ts`. Nothing is imported from or by `src/stand-in/`.

## Interfaces

`src/check/read-doc.ts`: `readDoc(input: unknown): { doc: PostDoc | null; faults: { channelId: string | null; path: string }[] }`

- The answer is a new plain object with own members only; the input is not changed and not kept.
- Exactly the members of the type, no more, no less, of the right types: `format` 1; `language` text; ids and keys 1 to 200 characters and not `__proto__`, `constructor`, `prototype`; numbers never where texts belong; `wishes` only `crop` or `ground`; at most 50 channels, 100 media ids, 200 claims, 100 options or alternative texts, 200 hashtags; a channel's text and the base text at most 100,000 characters, every other text 10,000.
- A fault inside one channel leaves only that channel out, with `channelId` and `path` (`channels.a.text`). A fault anywhere else, or more than 262,144 bytes as JSON counted while reading: `doc` is null.
- A getter that throws, a Proxy, a cycle, very deep values, a sparse list, a list for a text: a fault, never an exception. It never goes deeper than the type.

`src/check/signs.ts`, each a list of `{ from, to }` in the order of the text:

- `hiddenSigns(text)`: half a surrogate pair; control signs but line feed and tab; direction signs U+202A to 202E and 2066 to 2069; U+200B, 2060, FEFF, 00AD; tag signs (U+E0000 to E007F) outside a flag; and the joiners U+200C, 200D and the marks U+200E, 200F, 061C where neither neighbour is part of an emoji or a letter of a script that uses them (Arabic, Hebrew, Syriac, Thaana, N'Ko and the scripts of India, Sri Lanka, Myanmar, Khmer, Mongolian).
- `phonesIn(text)`: definition 6. `mailsIn(text)`: definition 3.
- All linear in the length: compare the time for 20,000 and 200,000 signs of the worst kinds (`+`, `0`, digits with spaces, `@`, `a.`, joiners): at most 40 times.

`docs/DECISIONS.md`: the rule for joiners; the phone rule without a country; the limits of `readDoc`.

## Done when

- `test/read-doc.test.ts`: a good document comes back equal; for each member of each level a wrong type, a missing one and an extra one, with its path; every limit at and above; the hostile ones named above; by `fast-check` no exception for any value of `fc.anything()` with odd keys, prototypes and getters, and what comes back passes `readDoc` again without a fault.
- `test/signs.test.ts`: every clause with a text that has it and one that has not: families, flags with tags, Persian and Hindi with joiners, Hebrew with marks, prices, dates, times, numbers of models and articles.
- The gate's commands exit 0.

## Out of scope

Which of these is an error, and for whom (TPO9S06b).
