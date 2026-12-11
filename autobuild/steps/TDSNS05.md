# TDSNS05 · Components read tokens only: hard-coded colours and spacing sizes in packages/ui, packages/blocks and the apps moved to tokens

## Outcome

Every colour the screens draw comes from a design token, so a pack changes it (QDSN.2), and the
look under pack `default` stays exactly as today (QDSN.5). The audit of 11 December 2026 found:

| Where | Today | Becomes |
| --- | --- | --- |
| `packages/ui/src/components/ui/button.tsx`, `badge.tsx` (destructive) | `text-white` | `text-destructive-foreground` |
| `packages/ui/src/components/ui/dialog.tsx`, `sheet.tsx` (overlay) | `bg-black/50` | `bg-overlay` |
| `packages/blocks/src/blocks/chart/Component.tsx`, `calendar/entries.ts` | `var(--chart-n, #hex)` | `var(--chart-n)` |

TDSNS02 defined `--destructive-foreground`, `--overlay` and `--chart-1..5` in `styles.css` with
today's values, so each swap draws the same pixels. Search the scanned folders once more
(`packages/{ui,blocks,blocks-staff,runtime,builder}/src`, `apps/*/src`, tests excluded) for hex
literals, `rgb(`/`rgba(`/`hsl(`/`hsla(`/`oklch(` literals, Tailwind palette colour classes
(`bg-`, `text-`, `border-`, `ring-`, `fill-`, `stroke-`, `from-`, `via-`, `to-`, `outline-`,
`divide-`, `shadow-`, `accent-`, `caret-`, `decoration-`, `placeholder-` followed by a palette
name such as `slate`, `gray`, `zinc`, `red`, `blue`, … `black`, `white`) and arbitrary colour values
(`-[#…]`, `-[rgb(…)]`), and move any other you find to the token with the same value.

These stay, because they are not the design's colours; TDSNS06 lists them as the check's exceptions
with these reasons, so do not change them:

- `packages/ui/src/theme/theme-provider.tsx` `#000000`/`#ffffff`: the readable text colour computed
  for a tenant's branding colour.
- `apps/admin/src/qr.tsx` `fill="#000"` and `bg-white`: a QR code must stay dark on light to scan.
- `apps/client/src/pwa/install-meta.ts` `#0f172a`: the browser's `theme-color` before branding loads.
- `packages/runtime/src/print/pdf.tsx` `#666666`, `#555555`, `#cccccc`: a printed PDF, not the screen.
- `packages/builder/src/theme-editor/ThemeEditor.tsx` `#000000`: an `<input type="color">` needs a
  hex value while the field is empty.

Sizes (spec: "colours and sizes"): arbitrary sizes that are a whole multiple of the spacing unit
(`0.25rem` = 4px) and only there because shadcn/ui wrote them that way move to spacing utilities with
the same value under pack `default`, so density follows the pack: `p-[3px]` → `p-0.75`,
`min-w-[8rem]` → `min-w-32`, `max-h-[300px]` → `max-h-75`, `max-h-[40rem]` → `max-h-160` (Tailwind 4
generates spacing utilities for multiples of 0.25 only; confirm each with the compile helper of
`apps/client/test/design-tokens.test.ts` or the built CSS). Hairlines and focus rings (`ring-[3px]`,
`w-[2px]`, `translate-y-[2px]`), the switch height `h-[1.15rem]` (not a multiple of 0.25), the small
radii (`rounded-[2px]`, `rounded-[4px]`) and font sizes (`text-[0.8rem]`) stay: they are not tokens
of pack schema 1; say so in one `- TDSNS05:` line.

Rule 14 of `autobuild/RULES.md` does not come into play (class swaps in our own components).

## Read

- The six files of the table and the size lines (`grep -rnoE "\b[a-z-]+-\[[0-9.]+(px|rem)\]"
  packages/ui/src packages/blocks/src apps/*/src`)
- `packages/ui/src/styles.css` (the token names TDSNS02 added)

## Owns

- `packages/ui/src/components/**`, `packages/blocks/src/**`, `packages/blocks-staff/src/**`,
  `packages/runtime/src/**`, `packages/builder/src/**`, `apps/*/src/**`: class and colour swaps only
- Tests next to the changed components when a test named the old class
- `docs/DECISIONS.md`: `- TDSNS05:` lines at the end

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: frozen contract files, the
  browser suite, `default.json` and the two tests of TDSNS02, the owner's documents.
- `packages/ui/src/styles.css` (TDSNS02 defined the tokens; a missing token means a missed audit
  line: report it under Deviations instead).
- The exceptions listed above.

## Interfaces

- Consumes: the tokens of TDSNS02.
- Provides: folders free of hard-coded colours outside the exceptions, which TDSNS06's check then
  keeps free.

## Done when

- `pnpm verify` exits 0.
- `pnpm test packages/ui/test packages/blocks/test` passes.
- The first check of this step in `autobuild/plan.json` finds none of `text-white`, `bg-black/50` and
  the five chart hex literals left in `packages/ui/src` and `packages/blocks/src`.
- The browser checks of this step pass unchanged (dialogs, the calendar block and its accessibility
  scan: colour contrast unchanged).

## Out of scope

- The check that keeps the folders free (TDSNS06); new tokens in the schema; any new screen.
