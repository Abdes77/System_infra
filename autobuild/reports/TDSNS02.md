STATUS: DONE

# TDSNS02: pack `default` equals today's look

## Done when

- `pnpm verify` exits 0. I ran it in the background and the log ended with `EXIT 0` and
  `Test Files 719 passed | 14 skipped (733)`, `Tests 25997 passed | 23 skipped (26020)`.
- `pg_ctlcluster 16 main start; pnpm test packages/config/test/design apps/client/test/design-tokens.test.ts packages/ui/test/app-shell.test.tsx`
  printed `Test Files 7 passed (7)`, `Tests 65 passed (65)`. The two new files hold 16 tests:
  - default-pack.test.ts has 10:
    - registry pack == default.json
    - light tokens == `:root`
    - dark tokens == `.dark`
    - radius
    - `--design-shadow-*` == pack shadows
    - `:root`/`.dark` declare nothing outside the pack
    - spacing, fonts and shadows == the installed `packages/ui/node_modules/tailwindcss/theme.css`, read by path
    - inline snapshot of `appliedDesign(default)` with `variables: {}`, plus dark `{}`
  - design-tokens.test.ts has 6:
    - every colour token goes out as `var(--<token>)`
    - spacing, radius, font-mono, and font-sans through `--default-font-family: var(--font-sans)` and the html `font-family: var(--default-font-family, …)`
    - each shadow utility reads `var(--design-shadow-<size>)`
    - each of `shadow-xs`, `shadow-sm`, `shadow`, `shadow-md`, `shadow-lg` is compared with a second compile of plain `@import "tailwindcss"`. The test compares the full rule text: selector, `--tw-shadow` and the `box-shadow` composition with the inset and ring layers. On our side, `var(--design-shadow-*)` is swapped for the pack value. On the plain side, `var(--tw-shadow-color, X)` is read as `X` and nothing else is changed. The test also asserts that the plain rule contains that wrapper.
    - the check really detects `shadow-red-500`, `shadow-(--primary)` and `shadow-primary` (as `--tw-shadow-color:` in the utilities layer)
    - none of these appear in the compiled candidates of `packages/ui/src`, `packages/blocks/src`, `packages/blocks-staff/src`, `packages/runtime/src`, `apps/*/src`
  - `packages/ui/test/app-shell.test.tsx` passes and was not changed.
- Browser checks: `pnpm test:e2e e2e/modal.spec.ts e2e/a11y/client.spec.ts` gave `13 passed (2.4m)` and exit 0. No server is left running.
- No component file changed. `git status` shows `packages/ui/src/styles.css`, the two new tests, `docs/DECISIONS.md`, `packages/config/test/design/registry.test.ts` (see Deviations) and `autobuild/state.json` (the orchestrator's).

## What was built

- `packages/ui/src/styles.css`:
  - `:root` and `.dark` now define `--destructive-foreground`, `--overlay` and `--chart-1..5` with the values in default.json:
    - `--destructive-foreground` is `oklch(1 0 0)`, the `text-white` drawn today.
    - `--overlay` is `oklch(0 0 0 / 50%)`, the `bg-black/50` of dialogs and sheets.
    - `--chart-1..5` take the chart block's fallbacks.
  - `:root` defines `--design-shadow-xs/sm/md/lg` with Tailwind's values.
  - `@theme inline` maps `--color-destructive-foreground`, `--color-overlay` and `--color-chart-1..5`. It also maps `--shadow-xs/sm/md/lg: var(--design-shadow-*)` and `--shadow: var(--design-shadow-sm)`, because the bare `shadow` has the `sm` value in 4.3.5.
  - Tailwind 4.3.5 keeps the computed value identical this way, so no `@utility` override was needed.
- `apps/client/test/design-tokens.test.ts` exports `compileStyles(candidates, css?)`, `utilityRule`, `utilitiesLayer`, `stylesPath` and `defaultPack` for TDSNS05. `compileStyles` resolves `@import` the way `apps/client/tailwind.ts` does: it uses the same `locate` and the same `compile` options. `tailwind.ts` does not export `locate`, so the test repeats it.
- `docs/DECISIONS.md` has two `- TDSNS02:` lines. The first records the shadow mapping and its limit: no `shadow-<colour>` or `shadow-(<token>)` colour utility. The second records the new tokens.

## Deviations

- `packages/config/test/design/registry.test.ts` (TDSNS01's test, outside "Owns") was corrected. Its check "keeps the default pack equal to the stylesheet colours" read every declaration in `:root` as a colour or `--radius`. It therefore failed once the brief's `--design-shadow-*` landed in `:root`. It now compares `--design-shadow-*` with `pack.shadows[size]` and keeps every other assertion as it was, so the check is no weaker.
- `shadow-2xs`, `shadow-xl`, `shadow-2xl` and `inset-shadow-*` keep Tailwind's inlined values. The pack has no token for them and no component uses them. This is recorded in DECISIONS.
- default.json needed no correction: every value matched the stylesheet and theme.css.

## Skipped

- None.

## Rule 14 and 16

- Rule 14 does not apply: the brief uses the installed `tailwindcss` compiler, and nothing was searched or copied.
- Rule 16: no screen or UI part was built or deferred.
