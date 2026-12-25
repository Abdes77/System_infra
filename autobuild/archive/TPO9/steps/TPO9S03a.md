# TPO9S03a: Counting and fitting a text

## Gate

`node autobuild/steps/tpo9-checks.mjs step TPO9S03a` (your test files with their least number of tests, the exact exports, answers the plan fixed, a line in `docs/DECISIONS.md`), `pnpm install --frozen-lockfile`, `pnpm test tools/checks`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Run them before you report. The tests of the whole package stay under 20 s; the report says `Package tests: <n> s`. Never a raised timeout, a skip or a retry.
No full `pnpm verify` in this step: TPO9S02 and TPO9S10 run it for the track.

## Outcome

A text is counted as each network counts and arranged without ever being cut. Addresses, hashtags and mentions are found by one rule.

## Read

- `autobuild/steps/TPO9-DEFINITIONS.md` (rules 1 to 10, 15)
- `docs/design/part-58.md` lines 113 to 129 (3.2, 3.3) and the paragraph "Fitting" near line 279
- `packages/posts/src/{rules,doc,limits,index}.ts`

## Owns

`packages/posts/**`; added lines in `pnpm-workspace.yaml` and `tools/checks/pins.mjs`; `pnpm-lock.yaml`; `docs/DECISIONS.md`.

## Do not change

- `autobuild/` but your own report; `packages/posts/test/walk/`, `packages/posts/test/x-weights.json` (three wire tracks build on what they hold); every other package; `docs/design/`, `docs/REQUIREMENTS.md`, `docs/plan/`, `CLAUDE.md`, `tools/verify.mjs`, `vitest.config.ts`, `biome.json`, `tsconfig.base.json`. An edit there is undone and the attempt fails.

## Rules here

- `src` is pure: relative imports with `.ts`, no Node built-in, no `@erp/` package, no clock, chance, network or changing module state; `Date` only in `src/time.ts`. `test/pure.test.ts` and the rule `posts-core` hold it. Erasable TypeScript only (plain `node` runs it). Every test file begins with `// @vitest-environment node`.
- The words `company`, `contact`, `deal` stand in no identifier and no string of `src` (`no-crm-code`); comments may have them.
- A type may only grow by an optional member or a new value, with a line in `docs/DECISIONS.md`; three tracks build on them.
- Your exports go into `src/index.ts` and `test/surface.test.ts`: exactly those named here. New lines of `docs/DECISIONS.md` go at its end, each beginning `- TPO9S03a: `.
- Rule 14 of `autobuild/RULES.md`: what counts as one emoji and which last labels exist are generic: `emoji-regex` 11.0.0 (MIT, no dependencies) and `tlds` 1.261.0 (MIT, no dependencies; its entry is JSON: `import tlds from 'tlds' with { type: 'json' }`). Both were tried by the plan. `twitter-text` is not taken: last version of 2022, four dependencies with `core-js` 2; it is the measure only, by `test/x-weights.json`. The report says what was searched and used. A new package gets one line in the catalog of `pnpm-workspace.yaml` (exact version), one in `tools/checks/pins.mjs` with its use and licence, and one in the list of allowed packages of `test/pure.test.ts`; then `pnpm install`.

## Interfaces

- `src/finders.ts`, not exported by the entry: `addressesIn(text)`, `hashtagsIn(text)`, `mentionsIn(text)`, each a list of `{ from, to }` in the order of the text; an address also has `certain: boolean`.
- `src/text.ts`:
  - `countText(text, how: CountWay): number`, definitions 8 and 9.
  - `formOf(media: readonly { kind: MediaKind }[]): PostForm | null`, definition 10.
  - `normalText(text)`: NFC, line ends as `\n`, the signs U+200B, 2060, FEFF, 00AD gone, every run of white space one space, trimmed. No change of case. It is used for *found* and `same_text`.
  - `fitText(text, rules, parts): FitResult`: the text, then the link where `rules.link[form]` is `in_text` and it does not stand in the text yet (definition 15), then the hashtags not yet in the text, up to `rules.text.hashtags` with those already there, then the AI line where it is due. Each part on lines of its own after an empty line. A link for `none`, a hashtag above the number and a due line without words go into `leftOut`; a link for `field` is in neither. Fitting a fitted text changes nothing. No form (null) is treated as `pictures`.
  - `aiLineDue(rules, media, always): boolean`, not exported by the entry; TPO9S06b uses it: `aiMark.picture` is `line_if_photographic` and an AI picture is photographic, or `always` and any medium is by AI.
- Work is linear in the length: no pattern that walks back over the text; a text of 100,000 `@`, `#`, `.` or `-` is one of the tests (compare the time for 20,000 and 200,000 signs: at most 40 times).

`docs/DECISIONS.md`: the two packages; the count of a doubtful address; the eye in the speech bubble; `cut` means a part left out.

## Done when

- `test/text.test.ts`: all of `x-weights.json` (never less than `weight`, equal where `exact`); each way of counting; every way of `link` with and without the link in the text; hashtags already there, too many, doubled; the AI line due, not due, without words; `fitText` twice is `fitText` once by `fast-check` over all seven rules and texts with odd signs.
- `test/finders.test.ts`: for each of the definitions 1, 2, 4 and 5 every clause with a text that fits and one that does not.
- The gate's commands exit 0.

## Out of scope

Files (TPO9S03b), judging a post (TPO9S06b), shortening a text (TPO3), phone and mail (TPO9S06a).
