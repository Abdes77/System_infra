# TDSNS02 review

## Problems found

1. **The shadow limit was recorded and tested only in part (minor, would hurt later steps).** A
   shadow utility that reads a whole `--design-shadow-*` variable ignores `--tw-shadow-color`, as the
   step records. It also ignores the opacity modifier: `shadow-sm/50` sets `--tw-shadow-alpha: 50%`,
   but its `--tw-shadow` is now `var(--design-shadow-sm)`. A plain build gives
   `oklab(from rgb(0 0 0 / 0.1) l a b / 50%)` instead, so the alpha would be silently lost. The
   source check looked only for `--tw-shadow-color:` and would have let such a class through. No
   source uses one today.
   - Changed `apps/client/test/design-tokens.test.ts`:
     - A new test proves that the check recognises `shadow-sm/50`.
     - The source check now also asserts that no `--tw-shadow-alpha:` occurs in the utilities layer.
   - Added a `- TDSNS02 (review):` line at the end of `docs/DECISIONS.md`.
   - This file is protected from TDSNS03 on, so it was tightened now.

## Checked, no change needed

- **Compile test:**
  - It really compiles a second stylesheet that holds only `@import "tailwindcss"`.
  - It compares the whole rule text of `shadow-xs`, `shadow-sm`, `shadow`, `shadow-md` and `shadow-lg`: the selector, `--tw-shadow`, and the `box-shadow` composition with the inset and ring layers.
  - I printed both outputs. They match after two substitutions:
    - in our output, `var(--design-shadow-*)` becomes the pack value;
    - in the plain output, `var(--tw-shadow-color, X)` becomes `X`.
  - Layer count, offsets and colours are identical. In both builds, `@property --tw-shadow-color` has no `initial-value`, so the fallback `X` is what the browser computes. The normalisation hides no difference.
  - The bare `shadow` has the `sm` value in plain 4.3.5, so it correctly reads `--design-shadow-sm`.
- **Imports and candidates:** `compileStyles` resolves `@import` with the same `locate` and compiler options as `apps/client/tailwind.ts`. It extracts candidates with the same regex, over the five source trees the brief names.
- **Snapshot test:**
  - It reads spacing, fonts and shadows from `packages/ui/node_modules/tailwindcss/theme.css` by path, not from constants.
  - Colours and `--radius` are compared for light and dark.
  - It also checks that `:root` and `.dark` declare nothing outside the pack.
  - The inline snapshot shows `variables: {}`.
- **New tokens:**
  - `--destructive-foreground` matches the `text-white` of the button and badge.
  - `--overlay` matches the `bg-black/50` of the dialog and sheet.
  - `--chart-1..5` match the fallbacks in the chart and calendar blocks.
  - All of these are mapped in `@theme inline`.
- **Run-time variables:** `apply.ts` emits `--design-shadow-*`, which matches the variables the utilities now read.
- **No component changed.** Arbitrary shadows (`shadow-[...]` in the sidebar) are unaffected.
- **`registry.test.ts` (TDSNS01's test, outside Owns):** the change is needed and does not weaken it. `--design-shadow-*` is now compared with `pack.shadows`, and every other assertion is unchanged. It is not a frozen contract file. No frozen contract file changed.
- **Third-party code and security:** nothing was copied, so `THIRD_PARTY.md` needs no row. No security surface.

## Commands run

- `pnpm test packages/config/test/design apps/client/test/design-tokens.test.ts packages/ui/test/app-shell.test.tsx`: 7 files, 66 tests passed.
- `pnpm verify`: `verify: ok`, exit 0. 719 test files passed, 14 skipped; 25998 tests passed.
- The browser checks were not re-run: this review changed only a unit test and `docs/DECISIONS.md`, not `styles.css`.
