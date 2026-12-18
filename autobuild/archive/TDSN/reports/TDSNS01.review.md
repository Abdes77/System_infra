# TDSNS01 review

Reviewed the diff 21766c9e..5b78f64f: `packages/config/src/design/**`, `packages/config/test/design/**`,
`packages/config/package.json`, the two catalog keys in `en.json` and `ar-XB.json`, and the three
`- TDSNS01:` lines in `docs/DECISIONS.md`.

## Problems found and fixed

1. **Built-in packs could be changed in place (medium).** `BUILT_IN_DESIGN_PACKS` froze only the
   array. The pack objects (the JSON module instances) stayed mutable. Every tenant and request on the
   server shares them, so one caller that changed `designPack('default').colors...` would change the
   look for every tenant and also break the "`designVariables(default)` is `{}`" baseline.
   Fix: `registry.ts` now deep-freezes the built-in packs. Test: `registry.test.ts` "keeps the built-in
   packs immutable" (an assignment throws `TypeError` and the value stays the same).
2. **A colour token that was not a string got the wrong code (low).** `parseDesignPack` returned
   `bad_value` for `colors.<mode>.<token>` when the value was a number, `null` or an object, where it
   should return `bad_color`. Fix: in `schema.ts`, every issue on a colour token that is present now
   maps to `bad_color`. Test: `schema.test.ts` "refuses a colour token that is not a string as a bad
   colour".

## Checked, no change needed

- The pack colours match `packages/ui/src/styles.css` `:root`/`.dark` character for character (a test
  checks this too). The added tokens match the brief. Fonts and shadows match the installed
  `tailwindcss/theme.css` (4.3.5), with whitespace collapsed.
- `compact-dark-topbar` has `appearance` dark, a distinct dark `primary`, `sidebar-primary` and `ring`,
  the default light set, spacing `0.2rem`, radius `0.375rem`, lighter shadows and layout `topbar`.
- The grammar is closed. No value can contain `;`, `{`, `}`, `<`, `(` outside `oklch(`/`rgb(`, `url(`,
  `var(`, `@` or named colours. Blur is never negative. Shadows have at most 4 layers. Lists are at
  most 300 characters. Every object is `.strict()`.
- Recorded deviation (16 font families and single quotes, so the exact Tailwind font text fits): this is
  necessary and safe.
- The interfaces match the brief: `types.ts` names, `parseDesignPack` codes, registry functions and
  `designPackList` order, `designVariables`/`appliedDesign` with the mode parameter, and the package
  exports `./design` and `./design/schema`.
- Browser entry: `types.ts`, `grammar.ts`, `registry.ts`, `apply.ts` and `index.ts` import no zod and
  no schema, and a test proves it.
- Each "Done when" item has a real test, and no test was weakened. No frozen contract file
  (`packages/*/test/contract/**`, `docs/contracts/**`) changed. Nothing was copied (values only), so
  `THIRD_PARTY.md` needs no row. The rule 14 search is reported.

## Commands run

- `pnpm test packages/config/test/design`: 4 files, 43 tests passed.
- `pnpm verify`: `Test Files 717 passed | 14 skipped`, `verify: ok`, exit 0.
