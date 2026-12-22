# TDSNS04 · Shell layout variants `sidebar` and `topbar` through the shell's props, switched without remount

## Outcome

`AppShell` of `@erp/ui` (used by the admin app directly and by the client app through
`RuntimeShell` of `@erp/runtime`) draws the shell layout a design asks for (QDSN.1, QDSN.4):

- `AppShellProps` gains `layout?: DesignLayout` and `sidebarVariant?: DesignSidebarVariant`; when a
  prop is absent the value comes from `useDesign()` (TDSNS03), so `layout="sidebar"` with
  `sidebarVariant="sidebar"` is the default and draws exactly today's markup (the existing tests and
  the browser suite stay as they are). `RuntimeShell` already passes every prop but `nav` through;
  keep it so.
- `[data-slot="app-shell"]` carries `data-layout="sidebar" | "topbar"`.
- `sidebarVariant` reaches `<Sidebar variant=…>` (the variants the component already has).
- `layout="topbar"`: no sidebar column. The header holds the brand, then the navigation as a
  horizontal bar (a leaf is a link with `aria-current="page"` when active; a branch is a menu holding
  its children, nested branches as sub-menus, every entry reachable by keyboard), then `headerStart`
  and the user menu. On a narrow screen the bar scrolls sideways; nothing is cut off. Logical
  directions only (`ms-`, `me-`, `start`, `end`; `pnpm check` runs `logical-css`), so `dir="rtl"`
  mirrors it; no new built-in text (every label comes from the caller, `literal-text`). No
  restyling of anything the `sidebar` layout draws.
- **Build the menus from the `DropdownMenu` of `packages/ui/src/components/ui/dropdown-menu.tsx`**,
  which the shell already loads for the user menu (its `DropdownMenuSub` for nested branches), so the
  top bar adds no new dependency to the shell. Size budget: the top bar adds at most 1 kB gzip to the
  client shell (TDSNS12 measures the whole track's growth against main, at most 5 kB). Only if the
  dropdown cannot serve a requirement above (say which in the report) may another installed
  `radix-ui` primitive be used.
- Switching between the layouts never remounts the content: keep `SidebarProvider` and the element
  that wraps `<main>` (`SidebarInset`) at the same place in the tree for both layouts (render the
  sidebar or nothing in the same slot), so the page inside keeps its state and its DOM node.

Rule 14 of `autobuild/RULES.md` is satisfied by the installed `DropdownMenu` (an existing package,
first in the rule's order); copy nothing else unless the exception above applies, and then with a
`THIRD_PARTY.md` row under an allowed licence, nothing from n8n or the projects of `docs/SPEC.md`
section 4. Write in the report what you used.

## Read

- `packages/ui/src/layout/app-shell.tsx`, `packages/ui/src/theme/design.ts` (TDSNS03)
- `packages/ui/src/components/ui/sidebar.tsx` lines 100 to 200 (`SidebarProvider`, `Sidebar` props,
  `SidebarInset`), `packages/ui/src/components/ui/dropdown-menu.tsx`
- `packages/ui/test/app-shell.test.tsx`; `packages/runtime/src/nav/RuntimeShell.tsx`
- `apps/admin/src/views/shell.tsx` (how the admin app calls the shell; no change needed here)

## Owns

- `packages/ui/src/layout/**`, `packages/ui/src/index.ts`
- `packages/ui/test/app-shell-layout.test.tsx` (new); `THIRD_PARTY.md` (only under the exception)
- `docs/DECISIONS.md`: `- TDSNS04:` lines at the end

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: frozen contract files, the
  browser suite, `default.json` and the two tests of TDSNS02, the owner's documents.
- `packages/ui/test/app-shell.test.tsx` (today's layout must pass it unchanged).

## Interfaces

- Consumes: `useDesign()`, `DesignLayout`, `DesignSidebarVariant` (TDSNS03).
- Provides: `AppShell`'s `layout` and `sidebarVariant` props, used by TDSNS11 (switching tests) and
  TDSNS12 (both apps pass them from the active design).

## Done when

- `pnpm verify` exits 0.
- `pnpm test packages/ui/test packages/runtime/test/nav apps/admin/src/views/shell.test.tsx` passes,
  with `app-shell-layout.test.tsx` proving: `topbar` shows every label and link of a nested nav (a
  branch in a branch included) and no `[data-slot="sidebar"]`; `data-layout` follows the prop; with
  `dir="rtl"` the shell has `dir="rtl"`; `sidebarVariant="inset"` reaches the sidebar's
  `data-variant`; with no prop the layout comes from a surrounding `ThemeProvider` design; switching
  sidebar → topbar → sidebar keeps a stateful child's value and its DOM node.
- The browser checks of this step pass unchanged (right-to-left pages, staff sign-in, the admin
  accessibility scan).

## Out of scope

- Which pack uses `topbar` (TDSNS01 data, TDSNS11 tests); passing the layout from the apps (TDSNS12).
