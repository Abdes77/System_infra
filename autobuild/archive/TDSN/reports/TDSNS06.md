STATUS: DONE

Step TDSNS06: the `design-colors` check (`tools/checks/design-colors.mjs`), its allow list (`tools/checks/design-colors-allow.json`, holding the 9 literals TDSNS05 left, each with the reason TDSNS05 gave), six selftest fixtures (`tools/checks/fixtures/design-colors/`), wiring in `tools/checks/index.json` and the root `package.json`, and the one line in `CLAUDE.md`.

## Done when

1. `pnpm verify` exits 0. I ran it in full. The log ends with `verify: ok`, and the tests line reads `Tests 26031 passed | 23 skipped`. Its `pnpm check` line includes `design-colors`, `claude-md` and `selftest`, and the selftest printed:
   `selftest: design-colors/{arbitrary-color,hex-in-tsx,oklch-in-css,palette-class,rgb-in-style,unused-exception} fails as expected`, `selftest ok: 161 fixtures of 29 checks`.
   Biome gave one warning on the new file (`useRegexLiterals`). After that run I changed that one regex to a literal. Then I re-ran `npx biome check` on the file, which applied no fixes, and `pnpm check`, which ended with `check ok: … logical-css, design-colors, literal-text, … claude-md, … selftest`. I did not run the full `pnpm verify` again after this lint-only change.
2. `design-colors` is listed in `tools/checks/index.json`. The plan's check `node -e "if (!require('./tools/checks/index.json').includes('design-colors')) …"` printed `INDEX-OK`.
3. `pnpm check:design-colors` exits 0 and prints `design-colors ok: 292 files, 9 listed exceptions, 1 token file`.

Without the allow list, the check finds exactly the 9 TDSNS05 exceptions and nothing else:
- `qr.tsx`: `bg-white`, `#000`
- `install-meta.ts`: `#0f172a`
- `ThemeEditor.tsx`: `#000000`
- `pdf.tsx`: `#666666`, `#555555`, `#cccccc`
- `theme-provider.tsx`: `#000000`, `#ffffff`

So TDSNS05 missed no literal, and no token swap was needed.

The check's patterns cover everything the TDSNS05 grep matches:
- The class-start lookbehind is wider.
- The arbitrary-value prefixes are a superset.
- Colour functions use a word boundary.

There is one narrowing, which the brief asks for: hex digits count only at the colour lengths 3, 4, 6 and 8, and URL fragments, entities and private fields are not colours.

## Rule 14 search
- Installed packages: no stylelint, and no ESLint or Tailwind lint plugin.
- npm search "no hardcoded colors": `@amplify-ai/eslint-config` (an ESLint config) and `@moderneinc/biome-plugins` (UNLICENSED, GritQL). Neither runs as a plain Node check without a new linter or an allowed licence, so I adopted nothing and wrote the check like the other `tools/checks/*.mjs`.

Deviations:
- The brief does not set the literal format, so I chose one and recorded it in `docs/DECISIONS.md` (`- TDSNS06:`):
  - A palette class is reported and listed without its variants (`hover:bg-blue-500/50` becomes `bg-blue-500/50`).
  - A colour inside an arbitrary value is reported once, as the whole arbitrary value.
  - An allow entry silences every occurrence of its literal in its file.
- Each check result also prints `unused exception <file> <literal>` for an allow entry that matches nothing, and validates the allow entries (file, match and reason are required).
- `.d.ts` files are skipped, along with `test`, `tests` and `__tests__` folders and `*.test.*` files.

Skipped: none. No UI was built, so there are no `UI_DEFERRED` lines.
