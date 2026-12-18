# TDSNS06 · The check `design-colors`: no new hard-coded colours in the UI folders, with selftest fixtures and a listed exception file

## Outcome

`pnpm check` (so `pnpm verify`) refuses a new hard-coded colour in the folders the screens are made
of (QDSN.2, QDSN.6), so the design stays switchable after this track.

- `tools/checks/design-colors.mjs`, written like the other checks (`docs/HOWTO.md` "Add a check";
  `tools/checks/logical-css.mjs` is the closest example): takes an optional root as first argument,
  scans `.ts`, `.tsx`, `.css` and `.html` files under `packages/ui/src`, `packages/blocks/src`,
  `packages/blocks-staff/src`, `packages/runtime/src`, `packages/builder/src` and `apps/*/src`
  (test folders and `*.test.*` files excluded), and ends with `finish('design-colors', errors,
  summary)`. One error line per finding: `path:line: <kind> <literal>`. It finds:
  - hex colours `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa` (not inside an identifier, and not a URL
    fragment such as `href="#main"`);
  - colour functions `rgb(`, `rgba(`, `hsl(`, `hsla(`, `hwb(`, `lab(`, `lch(`, `oklab(`, `oklch(`,
    `color(`;
  - Tailwind palette colour classes: a colour utility prefix (`bg`, `text`, `border` and its side
    forms, `ring`, `ring-offset`, `fill`, `stroke`, `from`, `via`, `to`, `outline`, `divide`,
    `shadow`, `accent`, `caret`, `decoration`, `placeholder`), optionally after variants and `!`,
    followed by a palette name (`slate gray zinc neutral stone red orange amber yellow lime green
    emerald teal cyan sky blue indigo violet purple fuchsia pink rose black white`), an optional
    shade and an optional `/opacity`; and arbitrary colour values (`-[#…]`, `-[rgb(…)]`, `-[oklch(…)]`).
  It finds at least everything the pattern check of TDSNS05 (`autobuild/plan.json`) finds.
- Exceptions, narrow and listed:
  - `packages/ui/src/styles.css` is the one file where colours are defined (the token blocks); it is
    named in the check itself with that reason.
  - `tools/checks/design-colors-allow.json`: `[{ "file": "<path>", "match": "<exact literal>",
    "reason": "<why>" }]`. An entry silences only that literal in that file; an entry whose literal
    no longer occurs there fails the check (`unused exception`), so the list cannot rot. It holds
    exactly the exceptions TDSNS05 left, with its reasons (`theme-provider.tsx` contrast colours,
    `qr.tsx`, `install-meta.ts`, `print/pdf.tsx`, `ThemeEditor.tsx`).
- If the finished check finds a literal TDSNS05 missed, swap it for the token with the same value
  (one class or one value, as TDSNS05 did) and list it under Deviations; never widen an exception or
  the patterns to get a pass.
- Wiring: `"design-colors"` in `tools/checks/index.json` (so `pnpm check`, the selftest and
  `pnpm verify` run it); `"check:design-colors"` in the root `package.json` beside the other
  `check:*` scripts.
- Fixtures under `tools/checks/fixtures/design-colors/<case>/` (each case folder is the root the check
  scans, with an `expect.txt`): `hex-in-tsx`, `rgb-in-style`, `oklch-in-css` (a `.css` file under
  `apps/client/src`), `palette-class` (`hover:bg-blue-500/50` in a `className`), `arbitrary-color`
  (`bg-[#123456]`), `unused-exception` (an allow entry that matches nothing; the case folder holds its
  own `tools/checks/design-colors-allow.json`). The selftest proves each fails.
- `CLAUDE.md`, section "Text and layout", gets exactly one line, this text (backticks as shown):

  > - Colours come from design tokens (`packages/ui/src/styles.css`, packs in `@erp/config/design`); `pnpm check` runs `design-colors`.

  (`tools/checks/claude-md.mjs` allows at most 60 lines; today there are 52.)

Rule 14 of `autobuild/RULES.md` applies (a lint rule is generic): one short search of the installed
packages and npm for a linter rule that refuses hard-coded colours in TSX class strings and CSS under
an allowed licence; the repository's checks are plain Node scripts (`tools/checks/*.mjs`), so adopt one
only if it runs the same way without a new linter. Write in the report what you searched.

## Read

- `docs/HOWTO.md` "Add a check"; `tools/checks/logical-css.mjs`; `tools/checks/lib.mjs` lines 1 to 60
- `tools/checks/selftest.mjs`; `tools/checks/index.json`; one fixture of `tools/checks/fixtures/logical-css/`
- `docs/DECISIONS.md`: the `- TDSNS05:` lines (the exceptions and their reasons)

## Owns

- `tools/checks/design-colors.mjs`, `tools/checks/design-colors-allow.json`,
  `tools/checks/fixtures/design-colors/**`, `tools/checks/index.json`, root `package.json` (the one
  script), `CLAUDE.md` (the one line)
- One-class or one-value token swaps in the scanned folders, as described above
- `docs/DECISIONS.md`: `- TDSNS06:` lines at the end

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: frozen contract files, the
  browser suite, `default.json` and the two tests of TDSNS02, the owner's documents.

## Interfaces

- Consumes: the folders as TDSNS05 left them.
- Provides: the check every later step and track is measured with.

## Done when

- `pnpm verify` exits 0 (through `pnpm check` it runs `design-colors`, `claude-md` and the selftest,
  in which every `design-colors` fixture must fail for its expected reason).
- `design-colors` is listed in `tools/checks/index.json` (the check of this step).
- `pnpm check:design-colors` exits 0 on the repository and prints its summary.

## Out of scope

- Hard-coded sizes (QDSN.2 asks the check for colours only); packages outside the scanned folders
  (`packages/print`, `packages/server` e-mail templates).
