# TDSNS05 · Components read tokens only: hard-coded colours and rem sizes in packages/ui, packages/blocks and the apps moved to tokens

## Outcome

Every colour the screens draw comes from a design token, so a pack changes it (QDSN.2), and the
look under pack `default` stays exactly as today (QDSN.5). The audit of 11 December 2026 found:

| Where | Today | Becomes |
| --- | --- | --- |
| `packages/ui/src/components/ui/button.tsx`, `badge.tsx` (destructive) | `text-white` | `text-destructive-foreground` |
| `packages/ui/src/components/ui/dialog.tsx`, `sheet.tsx` (overlay) | `bg-black/50` | `bg-overlay` |
| `packages/blocks/src/blocks/chart/Component.tsx`, `calendar/entries.ts` | `var(--chart-n, #hex)` | `var(--chart-n)` |

TDSNS02 defined `--destructive-foreground`, `--overlay` and `--chart-1..5` in `styles.css` with
today's values. The first check of this step is the full pattern set the `design-colors` check
(TDSNS06) will use, over `packages/{ui,blocks,blocks-staff,runtime,builder}/src` and `apps/*/src`
(tests excluded): hex literals, colour functions (`rgb(`, `hsl(`, `oklch(` …), Tailwind palette
colour classes and arbitrary colour values. Today it lists exactly the table's lines; move any other
it lists to the token with the same value.

These stay, because they are not the design's colours; TDSNS06 lists them as the check's exceptions
with these reasons, so do not change them:

- `packages/ui/src/theme/theme-provider.tsx` `#000000`/`#ffffff`: the readable text colour computed
  for a tenant's branding colour.
- `apps/admin/src/qr.tsx` `fill="#000"` and `bg-white`: a QR code must stay dark on light to scan.
- `apps/client/src/pwa/install-meta.ts` `#0f172a`: the browser's `theme-color` before branding loads.
- `packages/runtime/src/print/pdf.tsx` `#666666`, `#555555`, `#cccccc`: a printed PDF, not the screen.
- `packages/builder/src/theme-editor/ThemeEditor.tsx` `#000000`: an `<input type="color">` needs a
  hex value while the field is empty.

Sizes (spec: "colours and sizes"): only arbitrary sizes in `rem` that equal a multiple of the
spacing unit move to spacing utilities, which then follow a pack's density with the same value under
`default`: `min-w-[8rem]` → `min-w-32`, `max-h-[40rem]` → `max-h-160`. Sizes written in `px`
(`p-[3px]`, `max-h-[300px]`, `ring-[3px]`, `w-[2px]`, `translate-y-[2px]`, `rounded-[2px]`,
`rounded-[4px]`) stay as they are: a spacing utility is in `rem`, which differs from `px` when the
reader changes the browser's font size. `h-[1.15rem]` (not a multiple of 0.25) and font sizes
(`text-[0.8rem]`) stay too. Say this in one `- TDSNS05:` line.

**Proof of identity:** `apps/client/test/design-swaps.test.ts` uses the compile helper of
`apps/client/test/design-tokens.test.ts` (TDSNS02) to compile each old/new pair (`text-white` /
`text-destructive-foreground`, `bg-black/50` / `bg-overlay`, `min-w-[8rem]` / `min-w-32`,
`max-h-[40rem]` / `max-h-160`) and asserts that their declarations are equal once each `var(--x)` is
replaced by its value in pack `default` (colours compared after converting both to sRGB, so
`#fff` equals `oklch(1 0 0)` and `color-mix(in oklab, #000 50%, transparent)` equals
`oklch(0 0 0 / 50%)`); and that `var(--chart-n)` resolves to the former fallback hex.

Rule 14 of `autobuild/RULES.md` does not come into play (class swaps in our own components).

## Read

- The six files of the table; the two size lines (`grep -rnE "min-w-\[8rem\]|max-h-\[40rem\]"
  packages/ui/src packages/blocks/src`)
- `packages/ui/src/styles.css` (the token names TDSNS02 added); `apps/client/test/design-tokens.test.ts`

## Owns

- `packages/ui/src/components/**`, `packages/blocks/src/**`, `packages/blocks-staff/src/**`,
  `packages/runtime/src/**`, `packages/builder/src/**`, `apps/*/src/**`: class and colour swaps only
- `apps/client/test/design-swaps.test.ts` (new); tests next to the changed components when a test
  named the old class
- `docs/DECISIONS.md`: `- TDSNS05:` lines at the end

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: frozen contract files, the
  browser suite, `default.json` and the two tests of TDSNS02, `packages/ui/src/styles.css` (a
  missing token means a missed audit line: report it under Deviations), the owner's documents.
- The exceptions listed above.

## Interfaces

- Consumes: the tokens and the compile helper of TDSNS02; the shell as TDSNS04 left it.
- Provides: folders free of hard-coded colours outside the exceptions, which TDSNS06's check keeps.

## Done when

- `pnpm verify` exits 0.
- `pnpm test packages/ui/test packages/blocks/test apps/client/test/design-swaps.test.ts` passes.
- The pattern check of this step in `autobuild/plan.json` prints nothing.
- The browser checks of this step pass unchanged (dialogs, the calendar block and its accessibility
  scan: colour contrast unchanged).

## Out of scope

- The check that keeps the folders free (TDSNS06); new tokens in the schema; any new screen.
