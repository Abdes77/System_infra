STATUS: DONE

# TDSNS03: ThemeProvider applies a design pack live

Files: `packages/ui/src/theme/design.ts` (new), `packages/ui/src/theme/theme-provider.tsx`,
`packages/ui/src/index.ts`, `packages/ui/test/theme-design.test.tsx` (new), one `- TDSNS03:` line
at the end of `docs/DECISIONS.md`.

## Done when

- `pnpm verify` exits 0: ran it; the log ends with `Test Files 720 passed | 14 skipped (734)`,
  `Tests 26005 passed | 23 skipped`, `verify: ok`, exit 0.
- `pnpm test packages/ui/test` passes: `Test Files 3 passed (3)`, `Tests 14 passed (14)`.
  `theme-design.test.tsx` proves:
  - with no `design`, the root has `data-design="default"`, no class `dark`, an empty `colorScheme`,
    and its inline style holds only the branding variables (`el.style.length` equals the count of
    `themeVariables(branding)`);
  - a design's variables are set; mode `dark` adds the class `dark` and `colorScheme: dark`;
  - a branding `primary` wins over the pack's `--primary` (and `--sidebar-primary`);
  - switching A to B to default removes A's and B's variables, the class and `colorScheme`, and
    leaves only the branding variables;
  - a stateful counter clicked to 3 keeps the same DOM node (checked by identity and by a
    ref-collected node list of length 1) and the value 3 after every switch, and `useDesign()` in
    it follows the switch;
  - unmount removes everything the provider set (`data-design`, class, `colorScheme`, all
    variables; `style.length` 0);
  - extra checks: a `dark` class the provider did not add is kept; `useTheme()` returns `design`,
    and a new design object with the same fields gives the same context value;
    `DEFAULT_APPLIED_DESIGN` has the brief's exact shape.
- Browser checks pass unchanged:
  `pnpm exec playwright test e2e/signin.spec.ts e2e/builder-theme.spec.ts e2e/a11y/client --trace off`
  gave `17 passed (2.6m)`, exit 0. Playwright started and stopped its own servers, and none are
  left running.

`packages/ui/test/app-shell.test.tsx` is unchanged and passes. `themeVariables`, `contrastOf` and
`directionOf` are unchanged.

## Deviations

- The context memo also depends on `layout` and `sidebarVariant`. Both are strings, so the memo
  still does not depend on a new object each render, and `useDesign()` can never return a stale
  layout (TDSNS04 reads it). Recorded in `docs/DECISIONS.md`.
- On a change or unmount, the class `dark` is removed only if the provider added it. A `dark` class
  someone else put on the root stays. Recorded in `docs/DECISIONS.md`.
- `dir` and `lang` moved to their own layout effect, with the same behaviour as before: still set
  and never removed. The design and branding share a second effect, so the branding is always
  written after the pack's variables.

Rule 14: no search; the brief marks this as platform-specific code. Nothing was copied.

UI deferred: none. No new screen was built.

## Skipped

None.
