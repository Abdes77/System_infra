STATUS: DONE

# TIP1S04 · Patterns and check digits by name

Built `packages/industry-packs/src/pattern.ts` (`parsePattern`, `matchesPattern`, `isCheckName`, `CompiledPattern`), the tests `test/pattern.test.ts` and `test/pattern-random.test.ts`, the export lines in `src/index.ts` and three DECISIONS lines.

## Done when

1. Both test files pass, nothing skipped, titles counted. The brief's vitest command (`pnpm exec vitest run packages/industry-packs/` with the label counter) exited 0 with 126 tests passed. In the two new files: `pattern ok:` 7 (wanted 7), `pattern refused:` 22 (20), `match:` 13 (12), `random pattern:` 5 (4), `no regexp:` 1 (1).
2. `src/index.ts` exports the three functions and `CompiledPattern`; the browser bundle builds. The esbuild command (`--platform=browser`) exited 0 with no output, and the `node -e "import(...)"` export check exited 0. The grep for `RegExp(`, `eval(`, `from '@erp/` and the others over `src` found nothing.
3. Pattern time: 1.14 s for `pattern-random.test.ts` (10,000 random patterns included), 0.01 s for `pattern.test.ts`.
4. `pnpm verify` exits 0, run to its end in the background; last line of `.tmp/tip1s04-verify.log`: `TIP1S04 verify exit 0`. 2376 test files passed and 34 skipped; 96981 tests passed and 63 skipped (none of the skipped are of this package).

Verify: exit 0
Verify time: 3188 s

Also run and green: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.

Rule 14: nothing searched. The brief asks for our own matcher for its own small grammar (Q48.105), and check-digit arithmetic belongs to `@erp/units`. Installed `fast-check` is used for the random tests.

Deviations:
- The step counter for the bounded-work test is an optional argument of `matchCounted`, exported from `src/pattern.ts` only, not from `src/index.ts`. `matchesPattern` keeps the two arguments of the brief.
- `{0}` is refused (the brief's `m >= 1`, read for the one-number form too); recorded in DECISIONS.
- No difference from `docs/design/part-48.md` was looked for or found beyond what the brief and the SPEC appendix state; the design file was not in the reading list.

Skipped: none.
