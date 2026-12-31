# Review of TIP1S11

## Found and changed

1. **Moderate, correctness (`packages/industry-packs/src/sections/address.ts`).** The builder's repair of an address inside a word knew a fixed list of signs. The same fault stayed open behind every other sign: `[x]:javascript:alert(1)` (a valid Markdown link definition), `x“javascript:alert(1)”`, `x»tel:+46…`, `x*mailto:info*`, `x!//intranet/x`, `x:\\srv\x` were no address, and `x(data:,x)` neither. Now one expression (`INSIDE`) finds a scheme, `//`, `\\` or `www.` behind any sign that is not a letter, digit, mark, `/`, `\`, `@`, `.`, `-` or `_`; the second split of the words is gone.
   - Cases: ten refused and three good texts and three long texts for the linear-work test in `test/address.test.ts`; two more signs in the `shortcut:` test of `test/sections.test.ts`.
   - Compared with the builder's version on 4 million random texts: nothing it refused is accepted now, and `looksLikeAddress` answers as `readsAsAddress` on all of them. That comparison was a throwaway script, not a test in the repository.
   - Known and kept: behind `/`, `\`, `@` or a hyphen within a word it does not count (`x/javascript:a`, `Teknisk-data:5`).
   - One line in `docs/DECISIONS.md` (`- TIP1S11 (review):`). It replaces what the builder's report says under `Got through:` about how the words are split.

## Checked, no change

- `attempts.json`, read entry by entry against the 13 kinds of the brief: 40 entries, everything named is there, the answers follow the rules of the brief, `prepares` and `section` are right.
- `src/attempts.ts`: the change is written as an own member, values are copied, the list is read by the schema, no cast of the list; it imports neither the JSON nor `testing.ts`.
- `attempts.test.ts` compares whole answers; nothing skipped or loosened. `src/index.ts` is unchanged and the bundle does not hold `attempts`.
- No frozen contract file and no path the builder was barred from was changed. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Run after the change

All of this step's checks exit 0: typecheck, lint, `pnpm check`, the package's tests (897 passed, every label counted), the bundle, the report and log lines. The full `pnpm verify` was not run again, as the brief says; the builder's `Verify: exit 0` is from before this change.
