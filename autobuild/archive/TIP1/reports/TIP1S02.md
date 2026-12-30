STATUS: DONE

Verify: exit 0
Verify time: 3049 s

Rule 14: nothing generic, no search. The words and placeholders are this product's own small glue; no file was copied.

## Done when

- **Both test files pass, nothing skipped, every label counted.** The step's check over `packages/industry-packs/`: "48 tests passed, every label counted" (`forms:` 1, `total:` 3, `fallback:` 6, `capital:` 4, `resolve:` 9, `uses:` 4, `linear:` 1).
- **`src/index.ts` exports the names; the browser bundle builds.** The esbuild check and the export check of plain `node` both passed, the bundle with no output.
- **The report has a line `For TIP8:`.** Below.
- **`pnpm verify` exits 0.** One run, last line of `.tmp/tip1s02-verify.log`: `TIP1S02 verify exit 0`. Test files 2372 passed, 34 skipped; tests 96849 passed, 63 skipped.

Checks 1 to 7 of the plan (`--only typecheck`, `lint`, `check`, tests, bundle, exports, grep) passed on their own too. `tsc --noEmit` of the package, run without the cache, passed.

For TIP8: from `@erp/industry-packs`:
`defineWord(key: string, neutral: { readonly en: WordForms; readonly sv: WordForms }): WordDefinition` (`{ key, neutral }`, frozen; throws `TypeError`);
`wordFormFault(form: string): WordFormFault` (`'empty' | 'long' | 'placeholder' | 'format' | null`);
`WORDS: Readonly<Record<string, WordDefinition>>`; `WORD_KEYS: readonly string[]`; `WORD_FORMS: readonly (FormName | CapName)[]`;
`wordsFor(pack: IndustryPack | null, language: string): Words`;
`resolveWords(text: string, words: Words): string`;
`wordsIn(text: string): WordUse[]` with `WordUse = { readonly at: number; readonly word: string; readonly form: string; readonly known: boolean }`.
Refuse at publishing every text where `wordsIn` has a use with `known: false`. Such a text can hold one placeholder inside a broken one, which `resolveWords` replaces; the answer can then read as a placeholder, and resolving it a second time would replace it. So resolve a text once.

## Deviations

- `test/lists.test.ts` (TIP1S01) is changed in one number: it counts every object the package exports and now finds 15 frozen lists instead of 12 (`WORDS`, `WORD_KEYS`, `WORD_FORMS`). Its other assertions run over the three new ones too.
- The brief's property "`resolveWords` leaves exactly the uses with `known: false`" holds by number for any text, and by content for texts without one placeholder inside another. With nesting (`$t(words:$t(words:unit.one).one)`) the one pass gives `$t(words:unit.one)`, which reads as known; the test states both.
- `wordsIn` takes no words, so `known` is judged by `WORDS` and `WORD_FORMS`; `resolveWords` goes by the table it is given. For an answer of `wordsFor` the two agree.
- Besides the required tests, three titled `define:` cover `defineWord`, `wordFormFault` and `wordTable`.
- From `docs/design/part-48.md` and the spec, where the brief holds: `defineWord` answers its definition instead of `void`; the pack's English comes before the neutral English.
- The other choices are the `- TIP1S02:` lines of `docs/DECISIONS.md`.

Skipped: none.

For the chain session: no failing test, no finding.
