STATUS: DONE

# TDSNS05: components read tokens only

Swaps made (all the pattern check listed, nothing else):
- `packages/ui/src/components/ui/button.tsx`, `badge.tsx` (destructive): `text-white` → `text-destructive-foreground`
- `packages/ui/src/components/ui/dialog.tsx`, `sheet.tsx` (overlay): `bg-black/50` → `bg-overlay`
- `packages/blocks/src/blocks/chart/Component.tsx`, `calendar/entries.ts`: `var(--chart-n, #hex)` → `var(--chart-n)`
- `packages/ui/src/components/ui/dropdown-menu.tsx` (2×), `select.tsx`: `min-w-[8rem]` → `min-w-32`
- `packages/blocks/src/blocks/calendar/Component.tsx`: `max-h-[40rem]` → `max-h-160`
- New `apps/client/test/design-swaps.test.ts`: the proof of identity. It compiles each old/new pair with `compileStyles`, reads each `var(--x)` as its pack `default` value (light and dark), or as Tailwind's theme value when the pack has none (`--color-white`, `--color-black`). It then checks that every declaration of the old class is equal to the new one: colours are compared in sRGB, `calc(var(--spacing) * n)` is evaluated. Both `bg-black/50` declarations are checked, the fallback and the `@supports` one. It also checks that the chart and calendar palettes are exactly `var(--chart-1..5)` and that the pack resolves them to the former fallback hex colours.
- `docs/DECISIONS.md`: the `- TDSNS05:` line on sizes.

## Done when

1. `pnpm verify` exits 0. I ran it in the background: `Test Files 722 passed | 14 skipped (736)`, `Tests 26031 passed | 23 skipped`, `verify: ok`, exit 0.
2. `pnpm test packages/ui/test packages/blocks/test apps/client/test/design-swaps.test.ts`: `Test Files 41 passed (41)`, `Tests 476 passed (476)`.
3. The plan's pattern check (the grep of the plan's checks with its exceptions) prints nothing. I ran it wrapped with `echo PATTERN-OK` and the output was only `PATTERN-OK`.
4. `pnpm test:e2e e2e/modal.spec.ts e2e/blocks-calendar.spec.ts e2e/a11y/calendar.spec.ts`: `14 passed (48.8s)`, exit 0. The browser specs were not changed.

## Deviations
- `design-swaps.test.ts` imports the helper from `design-tokens.test.ts`, where TDSNS02 exported it. Because of that import, vitest also runs that file's 7 tests a second time inside the new file. The cost is small and is recorded in DECISIONS.
- No token was missing from `styles.css`. Apart from the table's lines, the audit found only the two size lines the brief names.
- There are other `var(--chart-n, #hex)` strings in `packages/print/test` (snapshots and svg tests). I left them alone: they belong to `packages/print`, which is printed output, not screens, and is outside this step's folders and the pattern check.

## Skipped
- None.

## Rule 14
- Not applicable, as the brief says: these are class swaps in our own components. The small OKLCH→sRGB conversion in the test follows the published OKLab matrices; no package was added.

## UI deferred
- None. No screen was built.
