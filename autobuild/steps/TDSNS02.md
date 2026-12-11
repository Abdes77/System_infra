# TDSNS02 · Pack `default` equals today's look: the missing tokens in styles.css, the token snapshot and the compile test

## Outcome

The current look stays byte-identical as pack `default` (QDSN.5), and this is proven by tests, not
assumed. Three things hold when the step is done:

1. `packages/ui/src/styles.css` defines every token of `DESIGN_COLOR_TOKENS`
   (`packages/config/src/design/types.ts`) in `:root` and `.dark` with the value of
   `packages/config/src/design/packs/default.json`: the new ones are `--destructive-foreground`,
   `--overlay`, `--chart-1` to `--chart-5`, each with the value the components draw today, so nothing
   changes on screen. `@theme inline` maps the new colours (`--color-destructive-foreground`,
   `--color-overlay`, `--color-chart-1` …) so that `text-destructive-foreground`, `bg-overlay` and
   `var(--chart-1)` work for TDSNS05.
2. Fonts, spacing, radius and shadows are read at run time from CSS variables, so a pack can change
   them by setting variables on the root element: `--spacing`, `--radius`, `--font-sans` and
   `--font-mono` already are (Tailwind 4 utilities use `var(...)` for them); shadows are not, because
   Tailwind inlines the shadow values into each utility. Make the shadow utilities the components use
   (`shadow-xs`, `shadow-sm`, `shadow`, `shadow-md`, `shadow-lg`) read `--design-shadow-xs` …
   `--design-shadow-lg` (defined in `:root` with the default pack's values; the bare `shadow` reads
   the variable whose value it has today, `--design-shadow-sm` if the compiler shows they are equal),
   for example through
   `@theme inline { --shadow-sm: var(--design-shadow-sm); … }`, while the computed `box-shadow` of each
   utility stays what a plain Tailwind build gives today. If Tailwind 4.3.5 offers no way that keeps
   the computed value identical, find the closest one that does (a `@utility` override with the same
   composition) and record the choice in `docs/DECISIONS.md`; do not drop the token.
3. Tests prove 1 and 2:
   - `packages/config/test/design/default-pack.test.ts` (the token snapshot): parses the `:root` and
     `.dark` blocks of styles.css as text and asserts that every colour token and `--radius` of
     `default.json` (light and dark) equals the stylesheet's value exactly (whitespace normalised);
     that `spacing`, `fonts` and `shadows` equal Tailwind's defaults read from the installed
     `tailwindcss` `theme.css`; that `--design-shadow-*` in `:root` equal the pack's shadows; and an
     inline snapshot of `appliedDesign(default)` (`variables` is `{}`).
   - `apps/client/test/design-tokens.test.ts` (the compile test, reading `default.json` by path, not
     by import): compiles styles.css with the compiler of `tailwindcss` the way
     `apps/client/tailwind.ts` does, for a fixed list of candidates (`bg-primary`, `text-foreground`,
     `text-destructive-foreground`, `bg-overlay`, `bg-sidebar`, `p-4`, `rounded-md`, `font-mono`,
     `shadow-xs`, `shadow-sm`, `shadow`, `shadow-md`, `shadow-lg`, …), and asserts that every token
     of the pack reaches the output as `var(--<name>)` (colours, `--spacing`, `--radius`,
     `--font-sans` through the html default font, `--font-mono`, `--design-shadow-*`); and that each
     shadow utility, with `var(--design-shadow-<size>)` replaced by the pack's value, equals the same
     utility compiled from a stylesheet holding only `@import "tailwindcss"` (with
     `var(--tw-shadow-color, X)` read as `X`).

Rule 14 of `autobuild/RULES.md` does not come into play: the compiler of the installed `tailwindcss`
is used as `apps/client/tailwind.ts` uses it.

## Read

- `packages/ui/src/styles.css`; `packages/config/src/design/types.ts`, `apply.ts`, `packs/default.json`
- `apps/client/tailwind.ts` (how the compiler is called and `@import` resolved)
- `theme.css` of the installed `tailwindcss` (only the `--font-*`, `--spacing`, `--shadow-*` lines)
- `docs/DECISIONS.md`: the `- TDSNS01:` lines

## Owns

- `packages/ui/src/styles.css`; `packages/config/test/design/default-pack.test.ts`;
  `apps/client/test/design-tokens.test.ts`
- `packages/config/src/design/**` only to correct a value of `default.json` that TDSNS01 copied
  wrong (say why in the report)
- `docs/DECISIONS.md`: `- TDSNS02:` lines at the end

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: frozen contract files, the
  browser suite (`e2e/**`, `playwright*.config.ts`, `tools/accept/**`), the owner's documents.
- Component class names (TDSNS05 moves them to the new tokens).

## Interfaces

- Consumes: `DESIGN_COLOR_TOKENS`, `designPack`, `appliedDesign` (TDSNS01).
- Provides: the tokens `text-destructive-foreground`, `bg-overlay`, `--chart-1..5` for TDSNS05; the
  run-time shadow variables for packs; the two tests, which later steps may not change (they are
  protected from TDSNS03 on).

## Done when

- `pnpm verify` exits 0.
- `pnpm test packages/config/test/design apps/client/test/design-tokens.test.ts` passes with the
  assertions above.
- The existing `packages/ui/test/app-shell.test.tsx` passes unchanged.
- No component file changed (`git diff --stat` shows only the owned paths).

## Out of scope

- Applying a pack in the browser (TDSNS03); moving component classes to tokens (TDSNS05).
