STATUS: DONE

# TDSNS11 · Second pack `compact-dark-topbar`: readable colours and switching proven in component tests

## Done when

- `pnpm verify` exits 0. Ran it in the background because one shell call is too short for it:
  `verify: pnpm typecheck ok`, `verify: pnpm lint ok in 3.4 s`, `verify: pnpm check ok in 61.5 s`,
  `verify: pnpm test ok in 916.4 s`, `verify: ok in 916.6 s`, exit 0.
- `pnpm test packages/config/test/design packages/ui/test` gives `Test Files 12 passed (12)`,
  `Tests 100 passed (100)`. The two new files run verbose: 17 passed. The 12 contrast pairs are each
  a test. Ratios with the shipped colours: background/foreground 18.96, card 17.16, popover 17.16,
  primary 9.89, secondary 14.48, muted 5.83, background/muted-foreground 7.63, accent 14.48,
  destructive 4.76 (was 2.89), sidebar 17.16, sidebar-primary 5.03, sidebar-accent 14.48.
  - `packages/config/test/design/compact-dark-topbar.test.ts` writes the formulas itself: OKLCH to
    OKLab to linear sRGB with Ottosson's matrices, clamped; hex goes through the sRGB inverse
    transfer; then relative luminance and `(L1+0.05)/(L2+0.05)`. The formulas are checked against
    known values (21:1, 1:1, and #767676 on white at 4.54:1). An alpha colour throws. The test also
    checks that the pack parses, that it equals the registry's pack, and that `appliedDesign` gives
    `mode: 'dark'`, `layout: 'topbar'` and `--spacing: 0.2rem`. A variable is present exactly when
    its value differs from `default`'s dark set, for colours and for the other variables.
  - `packages/ui/test/design-switch.test.tsx` uses the real `appliedDesign` and `designPack` from
    `@erp/config/design`. It renders a `ThemeProvider` (with a branding primary) around an
    `AppShell` that has a nested nav and no layout prop, with a stateful page, and switches
    default → compact-dark-topbar → default. These follow the switch: `data-design`, the class
    `dark`, `colorScheme`, `--spacing: 0.2rem` (then removed) and `data-layout` (sidebar, topbar,
    sidebar). The branding `--primary` and `--sidebar-primary` stay on top throughout. Only the
    branding variables remain at the end. The page keeps the same DOM node and its count (2, then
    3). A second test checks that `appliedDesign(compact, 'light')` gives the light set with the top
    bar.
- `node tools/checks/imports.mjs` gives `imports ok: 2258 files, 10899 imports`, exit 0. No `src/`
  file of `packages/ui` imports `@erp/config`; only the test does, through the new dev dependency.

## Changes

- `packages/config/src/design/packs/compact-dark-topbar.json`: dark `destructive` changed from
  `oklch(0.704 0.191 22.216)` to `oklch(0.577 0.245 27.325)`, the red of the light set. The old value
  gave 2.89:1 under white text; the new one gives 4.76:1. No other value changed. The reason is in
  `docs/DECISIONS.md` (`- TDSNS11:`).
- `packages/ui/package.json`: added `"@erp/config": "workspace:*"` to devDependencies;
  `pnpm-lock.yaml` updated by `pnpm install`.
- New tests: the two files listed above.

## Rule 14

The contrast formulas come from published standards (WCAG 2 relative luminance and contrast ratio,
and the OKLab matrices). The packages installed were checked at planning time, and none is a
dependency of these packages. The review decided against adding a colour library, so the formulas are
written in the test. I did no other search and copied nothing.

Deviations: none. No gap was found in the provider or the shell, and `packages/ui/src` was not touched.

Skipped: none.
