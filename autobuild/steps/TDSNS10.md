# TDSNS10 · Second pack `compact-dark-topbar`: switching proven in component tests

## Outcome

A second built-in pack proves that choosing a design changes the whole look at once (QDSN.5): compact
density, dark colours, the top bar layout. Under `@erp/ui`, switching between `default` and it
changes colours, density, the dark mode and the shell layout live, keeps the branding colours on
top, and remounts nothing (QDSN.4, QDSN.6).

- `packages/config/src/design/packs/compact-dark-topbar.json`, valid against schema 1 (TDSNS01):
  `appearance` `dark`; `colors.dark` starts from the default pack's dark set (already used by the
  `.dark` block of `styles.css`, so its contrasts are known) and may change `primary`,
  `sidebar-primary`, `ring` and `chart-*`, keeping a text/background contrast of at least 4.5:1 for
  every `*-foreground` pair (compute it in the test with the WCAG formula after converting `oklch`/hex
  to sRGB; the test fails below 4.5); `colors.light` = the default pack's light set (required by the
  schema, unused while `appearance` is `dark`); `spacing` `0.2rem` (compact), `radius` `0.375rem`;
  fonts as `default`; shadows lighter than `default` or `none`; `layout` `topbar`.
- Registered in `registry.ts` (after `default`); name `common.design.packs.compact-dark-topbar`
  ("Compact dark, top bar") in `packages/i18n/locales/en.json`, then `pnpm i18n:test-language`.
- `packages/ui/test/design-switch.test.tsx`: a `ThemeProvider` around an `AppShell` (with a nested
  nav) and a stateful page, first with `appliedDesign(default)`, then
  `appliedDesign(compact-dark-topbar)`, then back. The pack must be passed in as data: build the
  `AppliedDesign` value in the test from the JSON file read by path (packages/ui may not import
  `@erp/config`), with the same rule as `appliedDesign` (variables differing from `default.json`).
  It proves: `data-design` follows; the class `dark` appears and goes; `--spacing` is `0.2rem` and
  then removed; the shell's `data-layout` is `topbar` then `sidebar` with no layout prop given; a
  branding `primary` stays on top in both; the page keeps its state and DOM node throughout.
- `packages/config/test/design/compact-dark-topbar.test.ts`: the pack parses; `appliedDesign` gives
  `dark: true`, `layout: 'topbar'`, `--spacing: 0.2rem` and only variables that differ from
  `default`; the contrast assertion above.

Rule 14 of `autobuild/RULES.md` applies to the WCAG contrast computation and the colour conversion:
one short search of the installed packages, then npm (for example `culori`, MIT); use one only as a
dev dependency of the test, else write the published formulas; report what you used.

## Read

- `packages/config/src/design/types.ts`, `registry.ts`, `apply.ts`, `packs/default.json`
- `packages/ui/test/theme-design.test.tsx` (TDSNS03) and `app-shell-layout.test.tsx` (TDSNS04): the
  helpers to reuse
- `docs/DECISIONS.md`: the `- TDSNS01:` to `- TDSNS04:` lines

## Owns

- `packages/config/src/design/packs/compact-dark-topbar.json`, `packages/config/src/design/registry.ts`
- `packages/config/test/design/compact-dark-topbar.test.ts`, `packages/ui/test/design-switch.test.tsx`
- `packages/i18n/locales/en.json` (the one key), `ar-XB.json` (generated); a dev dependency in
  `packages/config/package.json` only if the search finds one
- `docs/DECISIONS.md`: `- TDSNS10:` lines at the end

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: frozen contract files, the
  browser suite, `default.json` and the two tests of TDSNS02, the owner's documents.
- `packages/ui/src/**`: a gap found in the provider or the shell is reported under Deviations with
  the failing test, not patched here.

## Interfaces

- Consumes: `appliedDesign`, the registry (TDSNS01); `ThemeProvider`'s `design` (TDSNS03);
  `AppShell`'s layout from the design (TDSNS04).
- Provides: the pack key `compact-dark-topbar`, which TDSNS11's app tests switch to and the staff and
  tenant procedures accept.

## Done when

- `pnpm verify` exits 0.
- `pnpm test packages/config/test/design packages/ui/test` passes with the two new test files proving
  the points above.
- `designPackList()` lists `default` then `compact-dark-topbar`, each `nameKey` present in `en.json`.

## Out of scope

- The apps reading the chosen pack (TDSNS11); a picker screen (deferred, TDSNS13).
