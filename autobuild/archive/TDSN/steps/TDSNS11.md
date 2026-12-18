# TDSNS11 · Second pack `compact-dark-topbar`: readable colours and switching proven in component tests

## Outcome

The second built-in pack (its data came with TDSNS01) proves that choosing a design changes the
whole look at once (QDSN.5): compact density, dark colours, the top bar layout. Its colours are
readable, and under `@erp/ui` switching between `default` and it changes colours, density, the dark
mode and the shell layout live, keeps the branding colours on top, and remounts nothing (QDSN.4,
QDSN.6).

- **Contrast** (`packages/config/test/design/compact-dark-topbar.test.ts`): for the pack's active
  set (`colors.dark`), each of these pairs has a WCAG 2 contrast ratio of at least 4.5:1, computed
  in the test with the published formulas (OKLCH → OKLab → linear sRGB with the OKLab matrices,
  clamped; relative luminance; `(L1 + 0.05) / (L2 + 0.05)`); hex parsed directly; an alpha colour is
  not part of any pair:
  `background`/`foreground`, `card`/`card-foreground`, `popover`/`popover-foreground`,
  `primary`/`primary-foreground`, `secondary`/`secondary-foreground`, `muted`/`muted-foreground`,
  `background`/`muted-foreground`, `accent`/`accent-foreground`,
  `destructive`/`destructive-foreground`, `sidebar`/`sidebar-foreground`,
  `sidebar-primary`/`sidebar-primary-foreground`, `sidebar-accent`/`sidebar-accent-foreground`.
  Where a pair fails, change the pack's dark colour values (for example a darker `destructive` red
  under a white `destructive-foreground`) until it passes; no pair is exempted. No new dependency:
  write the formulas (no `culori` or similar).
- The same test: the pack parses; `appliedDesign(pack)` gives `mode: 'dark'`, `layout: 'topbar'`,
  `--spacing: 0.2rem` and only variables that differ from `default`'s dark set.
- **Switching** (`packages/ui/test/design-switch.test.tsx`): add `"@erp/config": "workspace:*"` to
  `devDependencies` of `packages/ui/package.json` (tests are outside the import rule of
  `.dependency-cruiser.cjs`, which skips `packages/*/test/`; `pnpm install` updates
  `pnpm-lock.yaml`) and import the real `appliedDesign` and `designPack` from `@erp/config/design`,
  never a copy of them. A `ThemeProvider` around an `AppShell` (with a nested nav) and a stateful
  page, first with `appliedDesign(default)`, then `appliedDesign(compact-dark-topbar)`, then back,
  proves: `data-design` follows; the class `dark` and `colorScheme: dark` appear and go; `--spacing`
  is `0.2rem` and then removed; the shell's `data-layout` is `topbar` then `sidebar` with no layout
  prop given; a branding `primary` stays on top in both; the page keeps its state and DOM node
  throughout; `appliedDesign(compact-dark-topbar, 'light')` gives the light set with the top bar.

Rule 14 of `autobuild/RULES.md`: the contrast formulas are published standards (WCAG 2, OKLab);
installed packages were checked at planning time and none is a dependency of these packages, and the
review decided against adding one, so write them; say so in the report.

## Read

- `packages/config/src/design/types.ts`, `registry.ts`, `apply.ts`, `packs/default.json`,
  `packs/compact-dark-topbar.json`
- `packages/ui/test/theme-design.test.tsx` (TDSNS03) and `app-shell-layout.test.tsx` (TDSNS04, with
  the merge's top-bar navigation case): the helpers to reuse
- `packages/ui/src/layout/app-shell.tsx` as merged with main (read only): besides `layout` and
  `sidebarVariant` it takes `onNavigate` (TNAV; sidebar and top-bar links click through
  `useFollow(onNavigate)`) and wraps the content in `Suspense`; the stateful page of the switching
  test sits inside that boundary and must keep its state and DOM node all the same
- `docs/DECISIONS.md`: the `- TDSNS01:` to `- TDSNS04:` lines

## Owns

- `packages/config/src/design/packs/compact-dark-topbar.json` (colour values only)
- `packages/config/test/design/compact-dark-topbar.test.ts`, `packages/ui/test/design-switch.test.tsx`
- `packages/ui/package.json` (the one dev dependency), `pnpm-lock.yaml`
- `docs/DECISIONS.md`: `- TDSNS11:` lines at the end (each colour changed and why)

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: frozen contract files, the
  browser suite, `default.json` and the two tests of TDSNS02, `packages/ui/src` (a gap found in the
  provider or the shell is reported under Deviations with the failing test), the owner's documents.

## Interfaces

- Consumes: `appliedDesign`, the registry (TDSNS01); `ThemeProvider`'s `design` (TDSNS03);
  `AppShell`'s layout from the design (TDSNS04).
- Provides: a readable `compact-dark-topbar`, which TDSNS12's app tests switch to.

## Done when

- `pnpm verify` exits 0.
- `pnpm test packages/config/test/design packages/ui/test` passes with the two new test files proving
  the points above, every listed pair at 4.5:1 or more.
- `node tools/checks/imports.mjs` exits 0 (no `src/` file of `packages/ui` imports `@erp/config`).

## Out of scope

- The apps reading the chosen pack (TDSNS12); a picker screen (deferred, TDSNS13).
