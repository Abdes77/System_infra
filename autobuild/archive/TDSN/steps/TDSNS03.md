# TDSNS03 · ThemeProvider applies a design pack live: CSS variables, `data-design`, dark mode, branding on top, no remount

## Outcome

`ThemeProvider` of `@erp/ui` applies a design to the whole app at once and switches it live
(QDSN.4), with the existing `builder.theme` colours on top (QDSN.3), and pack `default` leaves the
page exactly as today (QDSN.5).

- `packages/ui/src/theme/design.ts` (new): `AppliedDesign`, `DesignMode`, `DesignLayout`,
  `DesignSidebarVariant` with exactly the shape of `packages/config/src/design/types.ts` (TDSNS01;
  `packages/ui/src` may not import `@erp/config`, `.dependency-cruiser.cjs`, so the type is mirrored
  and the apps' `tsc` proves the two match when they pass one to the other), and
  `DEFAULT_APPLIED_DESIGN = { key: 'default', mode: 'light', variables: {}, layout: 'sidebar',
  sidebarVariant: 'sidebar' }`. Exported from `packages/ui/src/index.ts`.
- `ThemeProviderProps` gains `design?: AppliedDesign` (default `DEFAULT_APPLIED_DESIGN`). The layout
  effect, on the root element (`root ?? document.documentElement`):
  - sets `data-design="<key>"`;
  - when `design.mode` is `dark`, adds the class `dark` (`styles.css` has `.dark` and the `dark:`
    variant) and sets `style.colorScheme = 'dark'` (native controls and scrollbars follow); in
    `light` it removes both, so the root's inline style is exactly as today;
  - sets every variable of `{ ...design.variables, ...themeVariables(colors) }`: the tenant's
    branding (`builder.theme` colours) is written last, so it wins over the pack's `--primary`,
    `--accent` and their sidebar twins;
  - on a change or unmount, removes what it set before (variables, class, `colorScheme`,
    attribute), so switching back to `default` leaves only the branding variables, as today.
- The context value gains `design`; `useTheme()` returns `{ colors, lang, dir, design }`, and
  `useDesign()` returns the design. The memo depends on the design's key, mode and the identity of
  its `variables`, not on a new object each render.
- Switching the `design` prop never remounts children: the element tree under the provider is the
  same for every design, so a component keeps its state and its DOM node. No page reload.
- `themeVariables`, `contrastOf`, `directionOf` and their behaviour stay as they are
  (`packages/builder/src/preview/Preview.tsx` and its tests use them).

Rule 14 of `autobuild/RULES.md` does not come into play (platform-specific code, no generic piece).

## Read

- `packages/ui/src/theme/theme-provider.tsx`, `packages/ui/src/index.ts`
- `packages/config/src/design/types.ts` and `apply.ts` (the shape to mirror; read only)
- `packages/ui/test/app-shell.test.tsx` (test style: React root, `act`, happy-dom)
- `e2e/builder-theme.spec.ts` lines 95 to 108 and `e2e/signin.spec.ts` lines 38 to 50 (what the
  browser suite reads from the root's inline style; it must keep passing unchanged)

## Owns

- `packages/ui/src/theme/**`, `packages/ui/src/index.ts`
- `packages/ui/test/theme-design.test.tsx` (new)
- `docs/DECISIONS.md`: `- TDSNS03:` lines at the end

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: frozen contract files, the
  browser suite, `packages/config/src/design/packs/default.json` and the two tests of TDSNS02 (the
  proof that `default` is today's look), the owner's documents.
- `packages/ui/test/app-shell.test.tsx` (its ThemeProvider test must pass as it is).

## Interfaces

- Consumes: the `AppliedDesign` shape (TDSNS01).
- Provides: `AppliedDesign`, `DEFAULT_APPLIED_DESIGN`, `useDesign()`, `ThemeProvider`'s `design` prop:
  used by TDSNS04 (shell layout from the design), TDSNS11 and TDSNS12 (the apps pass
  `appliedDesign(...)` from `@erp/config/design`).

## Done when

- `pnpm verify` exits 0.
- `pnpm test packages/ui/test` passes, with `theme-design.test.tsx` proving: with no `design` the root
  has `data-design="default"`, no class `dark`, no `colorScheme` and only the branding variables in
  its inline style; a design's variables are set and mode `dark` adds the class and
  `colorScheme: dark`; a branding `primary` wins over the pack's `--primary`; switching A to B to
  default removes A's and B's variables, the class and `colorScheme`; a stateful child (a counter
  clicked to 3, its DOM node kept in a ref) has the same node and the value 3 after each switch;
  unmount removes everything the provider set.
- The browser checks of this step pass unchanged (sign-in colours, the builder theme preview, the
  client accessibility scan).

## Out of scope

- The shell's layout (TDSNS04); reading the pack in the apps (TDSNS12); any new screen.
