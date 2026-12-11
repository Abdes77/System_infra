# TDSNS01 · Design pack schema (version 1), registry and built-in pack `default` in `@erp/config/design`

## Outcome

A design pack is data (QDSN.1): one JSON file per built-in pack under
`packages/config/src/design/packs/<key>.json`, checked by a versioned zod schema and listed in a
registry that the server, the API contracts and both apps read. Nothing in a pack is ever run as
code: every value is matched against a closed grammar, so no pack can put arbitrary CSS (`url(`,
`;`, `{`, `}`, `var(`, `expression(`, `@import`) into the page. Every later step of track TDSN builds
on this contract; build exactly this shape (names are fixed, later briefs use them).

`packages/config/src/design/types.ts` (no zod import):

```ts
export const DESIGN_SCHEMA_VERSION = 1;
export const DESIGN_COLOR_TOKENS = ['background', 'foreground', 'card', 'card-foreground',
  'popover', 'popover-foreground', 'primary', 'primary-foreground', 'secondary',
  'secondary-foreground', 'muted', 'muted-foreground', 'accent', 'accent-foreground',
  'destructive', 'destructive-foreground', 'border', 'input', 'ring', 'overlay', 'chart-1',
  'chart-2', 'chart-3', 'chart-4', 'chart-5', 'sidebar', 'sidebar-foreground', 'sidebar-primary',
  'sidebar-primary-foreground', 'sidebar-accent', 'sidebar-accent-foreground', 'sidebar-border',
  'sidebar-ring'] as const;
export type DesignColorToken = (typeof DESIGN_COLOR_TOKENS)[number];
export type DesignLayout = 'sidebar' | 'topbar';
export type DesignSidebarVariant = 'sidebar' | 'floating' | 'inset';
export interface DesignPack {
  schema: 1;
  key: string;            // ^[a-z][a-z0-9-]{1,39}$, equal to the file name
  nameKey: string;        // catalog key `common:design.packs.<key>`
  appearance: 'light' | 'dark';
  colors: { light: Record<DesignColorToken, string>; dark: Record<DesignColorToken, string> };
  radius: string;         // CSS variable --radius
  spacing: string;        // --spacing (Tailwind's spacing unit: the density)
  fonts: { sans: string; mono: string };                   // --font-sans, --font-mono
  shadows: { xs: string; sm: string; md: string; lg: string }; // --design-shadow-xs ... -lg
  layout: DesignLayout;
  components?: { sidebar?: DesignSidebarVariant };         // the closed list of variants
}
export interface AppliedDesign {
  key: string; dark: boolean; variables: Readonly<Record<string, string>>;
  layout: DesignLayout; sidebarVariant: DesignSidebarVariant;
}
```

Value grammar (`schema.ts`, zod, every object `.strict()` so unknown keys are refused at every level;
`schema` must be exactly `1`; every colour token required in both sets):

- colour: `#rgb`, `#rrggbb`, `#rrggbbaa`; `oklch(L C H)` or `oklch(L C H / A)`; `rgb(R G B)` or
  `rgb(R G B / A)` (space syntax); numbers plain decimals, `L` and `A` may be percentages. Nothing else.
- `radius`: `0` or a number with `rem` (at most 2) or `px` (at most 32). `spacing`: a number with
  `rem` (0.125 to 0.5) or `px` (2 to 8).
- fonts: 1 to 10 comma-separated families, each letters, digits, spaces and hyphens, bare or in
  double quotes; at most 300 characters.
- shadows: `none`, or 1 to 4 comma-separated layers `<x> <y> [<blur> [<spread>]] <colour>` (lengths
  `0` or a number with `px`/`rem`, `x`, `y` and spread may be negative; Tailwind's own `--shadow-xs` is
  `0 1px rgb(0 0 0 / 0.05)`); at most 300 characters.

Functions:

- `schema.ts`: `designPackSchema`, `parseDesignPack(value: unknown): { ok: true; pack: DesignPack } |
  { ok: false; issues: { path: string; code: string }[] }` with at least the codes `unknown_key`,
  `bad_color`, `missing_token`, `unknown_variant`, `bad_value`, `bad_version`.
- `registry.ts`: `BUILT_IN_DESIGN_PACKS: readonly DesignPack[]` (static JSON imports,
  `with { type: 'json' }`), `DEFAULT_DESIGN_PACK_KEY = 'default'`, `designPack(key: string):
  DesignPack | undefined`, `isDesignPackKey(value: unknown): value is string`, `designPackList():
  { key: string; nameKey: string }[]` (`default` first, then by key).
- `apply.ts`: `designVariables(pack): Record<string, string>`: the CSS custom properties of the
  pack's active appearance (`--<colour token>`, `--radius`, `--spacing`, `--font-sans`, `--font-mono`,
  `--design-shadow-xs` … `-lg`) **whose value differs from the `default` pack's value for the same
  appearance**, so `designVariables(default)` is `{}` and the stylesheet stays the only source of
  today's look. `appliedDesign(pack): AppliedDesign` = `{ key, dark: appearance === 'dark',
  variables: designVariables(pack), layout, sidebarVariant: components?.sidebar ?? 'sidebar' }`.
- `index.ts` (the browser entry): types, registry and apply only. `package.json` of `@erp/config`
  gets the exports `"./design"` (index.ts) and `"./design/schema"` (schema.ts). The browser path
  imports neither zod nor `schema.ts`, so the client shell does not carry the schema (K6).

Pack `default.json`: `appearance` `light`, `layout` `sidebar`, no `components`. Colours copied
character for character from `packages/ui/src/styles.css` (`:root` = light, `.dark` = dark); the
tokens styles.css lacks today take the values the components draw today, the same in both sets:
`destructive-foreground` `oklch(1 0 0)` (buttons and badges use `text-white`), `overlay`
`oklch(0 0 0 / 50%)` (dialogs and sheets use `bg-black/50`), `chart-1` to `chart-5` `#2563eb`,
`#16a34a`, `#f59e0b`, `#dc2626`, `#7c3aed` (the fallbacks in
`packages/blocks/src/blocks/chart/Component.tsx`). `radius` `0.625rem`, `spacing` `0.25rem`; `fonts`
and `shadows` exactly Tailwind 4.3.5's defaults (`--font-sans`, `--font-mono`, `--shadow-xs` to
`--shadow-lg` in `theme.css` of the installed `tailwindcss`, found under `node_modules/.pnpm` after
`pnpm install`). TDSNS02 adds the missing tokens to styles.css and proves the equality; do not
edit styles.css here. Catalog: `common.design.packs.default` ("Standard") in
`packages/i18n/locales/en.json`, then `pnpm i18n:test-language`.

Rule 14 of `autobuild/RULES.md` applies to the CSS value grammar: one short search (installed
packages, then npm) for a colour/CSS value validator under an allowed licence. A general CSS parser
accepts far more than this closed grammar allows, so a small hand-written grammar is the expected
result; write in the report what you searched.

## Read

- `autobuild/SPEC.md` (QDSN.1, QDSN.5); `packages/ui/src/styles.css`
- `packages/ui/src/theme/theme-provider.tsx` (`themeVariables`: branding overrides `--primary`, `--accent`)
- `packages/ui/src/components/ui/sidebar.tsx` lines 136 to 160 (the sidebar variants)
- `packages/config/package.json`, `packages/config/src/features.ts` (comment style)
- `packages/server/src/connectors/text.ts` line 5 (JSON import form)

## Owns

- `packages/config/src/design/**`, `packages/config/test/design/**`, `packages/config/package.json`
- `packages/i18n/locales/en.json` (the one key), `packages/i18n/locales/ar-XB.json` (generated)
- `docs/DECISIONS.md`: `- TDSNS01:` lines at the end

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: frozen contract files, the
  browser suite (`e2e/**`, `playwright*.config.ts`, `tools/accept/**`), the owner's documents.

## Interfaces

- Provides: everything named above. Used by TDSNS02 (default pack), TDSNS03 (`AppliedDesign`, which
  `@erp/ui` mirrors structurally, since `packages/ui` may not import `@erp/config`), TDSNS07 and
  TDSNS08 (`isDesignPackKey`, `designPackList`), TDSNS10 (second pack), TDSNS11 (the apps).

## Done when

- `pnpm verify` exits 0.
- `pnpm test packages/config/test/design` passes: a valid fixture parses; one refused fixture per
  code above, plus injection attempts (`oklch(1 0 0); background:url(x)`, `var(--x)`, `red`,
  `expression(1)`, `}` in a font); a missing token in `light` and in `dark`; an unknown layout,
  sidebar variant and top-level key; schema `2`.
- The registry test: every built-in pack parses, its `key` equals its file name, its `nameKey`
  exists in `en.json`; `designPack('nope')` is undefined; `designPackList()` starts with `default`.
- The apply test: `designVariables(designPack('default'))` deep-equals `{}`; a fixture changing two
  tokens yields exactly those two variables, from the dark set when `appearance` is `dark`.
- A test reads `types.ts`, `registry.ts`, `apply.ts`, `index.ts` and finds no import of `zod` or
  `schema`.

## Out of scope

- styles.css and the snapshot of today's values (TDSNS02); applying a pack (TDSNS03); storage and API
  (TDSNS07, TDSNS08); the second pack (TDSNS10).
