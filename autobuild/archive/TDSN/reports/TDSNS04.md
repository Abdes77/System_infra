STATUS: DONE

# TDSNS04 · Shell layout variants `sidebar` and `topbar`

Changed: `packages/ui/src/layout/app-shell.tsx`; new `packages/ui/test/app-shell-layout.test.tsx`;
one `- TDSNS04:` line at the end of `docs/DECISIONS.md`. `packages/ui/src/index.ts` needed no
change (it already exports `./layout/app-shell` and `./theme/design`). `RuntimeShell` and the
admin shell are untouched: `RuntimeShell` passes every prop but `nav` through, so `layout` and
`sidebarVariant` reach `AppShell` already.

What was built:
- `AppShellProps` gains `layout?: DesignLayout` and `sidebarVariant?: DesignSidebarVariant`; an
  absent prop takes `useDesign().layout` / `.sidebarVariant` (default pack: `sidebar`/`sidebar`).
- `[data-slot="app-shell"]` carries `data-layout`.
- `sidebarVariant` is passed to `<Sidebar variant=…>`.
- `topbar`: the sidebar slot renders nothing; the header holds the brand, then
  `<nav data-slot="top-nav">` (horizontal, `overflow-x-auto`, `min-w-0 flex-1`, entries `w-max`
  so it scrolls sideways on a narrow screen), then `headerStart`, then the user menu. A leaf is an
  `<a>` with `aria-current="page"` when active; a branch is a `DropdownMenu` button; a nested
  branch is a `DropdownMenuSub` (in `DropdownMenuPortal`, so the parent menu's scroll box does not
  clip it); leaves inside menus are `DropdownMenuItem asChild` links (`role="menuitem"`,
  `aria-current`). Logical classes only; no new built-in text.
- No remount: `SidebarProvider` children are always `[sidebar-or-null, SidebarInset]`, and inside
  the header the four slots keep their positions; `<main>` stays the second child of
  `SidebarInset`. In `topbar` only, `SidebarInset` gets `min-w-0` (so the bar scrolls rather than
  widening the page); in `sidebar` the class list is exactly today's.

## Done when

1. `pnpm verify` exits 0
   - Ran `pnpm verify` (full, in the background, ~10 min). Tail:
     `Test Files  721 passed | 14 skipped (735)` / `Tests  26012 passed | 23 skipped (26035)` /
     `verify: ok` / exit 0.

2. `pnpm test packages/ui/test packages/runtime/test/nav apps/admin/src/views/shell.test.tsx`
   - Output: `Test Files  6 passed (6)` / `Tests  47 passed (47)`.
   - `app-shell-layout.test.tsx` proves:
     - `topbar` draws no `[data-slot="sidebar"]` (nor the sidebar toggle); the bar shows the
       group labels and the top leaves; Enter on the `Sales` menu button opens it (Companies link
       appears), ArrowRight on the nested `Deals` sub-trigger opens the sub-menu and the
       `/board` link appears with `role="menuitem"` and `aria-current="page"` (every label and
       link of a branch in a branch, reached by keyboard); brand first, user menu last.
     - an active top-level leaf is a link with `aria-current="page"`.
     - `data-layout` follows the prop (`sidebar` default, `topbar`, back to `sidebar`).
     - `dir="rtl"` (and `lang="ar"`) puts `dir="rtl"` on the shell in both layouts.
     - `sidebarVariant="inset"` (and `floating`) reach the sidebar's `data-variant`.
     - with no props, layout and variant come from a surrounding `ThemeProvider` design; a prop
       wins over the design.
     - switching sidebar → topbar → sidebar keeps a stateful counter's value (2, then 3) and the
       same DOM node for the counter and for `[data-slot="sidebar-inset"]`.
   - `packages/ui/test/app-shell.test.tsx` passes unchanged.

3. Browser checks of this step pass unchanged
   - Ran `pnpm test:e2e e2e/rtl.spec.ts e2e/admin/signin.spec.ts e2e/a11y/admin.spec.ts`:
     `15 passed (52.1s)`, exit 0. Playwright started and stopped its own servers.

## Size

The top bar adds about 0.5 kB gzip: `app-shell.tsx` bundled alone with esbuild
(minified, `react`/`lucide-react`/`radix-ui`/siblings external) is 1501 B gzip before and
2010 B after; the only new import is lucide's `ChevronDownIcon` (one icon) and the
`DropdownMenuSub*`/`DropdownMenuPortal` wrappers of the dropdown the shell already loads.
Within the 1 kB budget.

## Rule 14

Used the installed `DropdownMenu` of `packages/ui/src/components/ui/dropdown-menu.tsx`
(radix-ui, MIT) including `DropdownMenuSub` for nested branches. No search beyond that, nothing
copied, no `THIRD_PARTY.md` row, no other radix primitive needed.

Deviations:
- `SidebarInset` gets `className="min-w-0"` in `topbar` only, so the horizontal bar scrolls
  instead of widening the page (the brief asks that nothing is cut off on a narrow screen). The
  `sidebar` layout's markup is unchanged except the new `data-layout` attribute.
- The `<nav>` of the top bar has no `aria-label` (it would need new built-in text); it is the
  shell's only unlabelled navigation landmark. Group labels are shown as muted text before their
  entries. Recorded in `docs/DECISIONS.md`.

Skipped: none.

UI_DEFERRED: none (the step changes an existing shell through props; no new screen).
