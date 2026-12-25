STATUS: DONE

One file, `packages/ui/tailwind.ts`, is now the style build of both apps; `apps/client/tailwind.ts` and `apps/admin/tailwind.ts` only name their folder. It reads the app and every package the app reaches through `dependencies` (also through another package) that itself reaches `@erp/ui`. There is no list by hand. The `@source` line of `packages/ui/src/styles.css` was read by nothing and is removed.

Admin draws with the runtime: the builder's preview (`packages/builder/src/preview/Preview.tsx`) mounts `AppRuntime`, and its windows and drawers open in the staff app.

## Done when

**1. `pnpm verify`**

Verify: exit 0

- The exit code is that of the whole command, not of the tests alone. Its phases: typecheck ok, lint ok (9.8 s), check ok (67.5 s), test ok (2296.3 s); last line `verify: ok in 2296.4 s`.
- Tests: 2151 files passed and 33 skipped; 84,318 tests passed, 0 failed, 62 skipped (`.tmp/verify/vitest.json`).
- The tests started at 03:49:36 UTC. The last change to code or documents was at 03:35:11 UTC; nothing under `apps`, `packages`, `tools`, `e2e`, `docs` or `templates` is newer than the run. Attempt 2 changed only this report, so verify was not run again.
- It ran in the background: a first run in one shell call was cut off by the call's limit of ten minutes, not by a red test.

**2. `pnpm test apps/client/test apps/admin/test packages/builder/test packages/ui`**

Exit 0: 93 files, 1026 tests. The new test is `style-sources.test.ts` in `apps/client/test` and `apps/admin/test`, with its shared part in `tools/test/style-sources.ts`.

- It finds the packages an app draws with in the imports of its code, not in `package.json`, so it does not repeat the rule it checks.
- It runs the app's own plugin on the stylesheet, without a build of the app, and compares the classes.
- Seen red with the two old `tailwind.ts` files put back (3 failed, 11 passed): client `has every class of @erp/builder`; admin `has every class of @erp/builder` and `has every class of @erp/runtime`. Green with the repair.
- A lasting case leaves the builder out and expects its classes to be reported missing.
- `apps/client/test/design-tokens.test.ts` had a third copy of the list; it now uses the shared one, so it also covers the builder.

**3. `pnpm test:e2e e2e/builder-roles.spec.ts e2e/builder-schema.spec.ts e2e/navigation.spec.ts e2e/a11y/shell.spec.ts`**

Exit 0. Run together with `e2e/admin/templates`, `e2e/modal` and `e2e/rtl`: 19 passed. A second run of `e2e/a11y/client`, `e2e/a11y/role-apps`, `e2e/builder-page` and `e2e/builder-theme`: 19 passed. The whole of `pnpm test:a11y` was not run; these are its files that open the builder and the shell.

**4. `pnpm bundle:report`**

Shell 334.45 kB before, 334.63 kB after (at most 340). The stylesheet in it: 15.97 kB before, 16.14 kB after, gzip.

**5. Every class that is built now, by app, and what it changed**

"Both" means it was missing in client and admin. `pe-3` and `lg:` come from the repairs below.

| Class | App | What it changed on the screen |
|---|---|---|
| `lg:grid-cols-[14rem_1fr]` (was `md:`) | both | Pages, Data, Roles: the list stands beside the work from 1024 px; before, the work was under the whole list |
| `justify-start` | both | names in those lists; no difference seen, they already stood at the start |
| `list-none` | client | lists of the builder; no difference seen |
| `ms-4` | both | Pages: blocks inside a block are indented |
| `ms-6` | both | Navigation: items below an item, and the settings of an item, are indented; before, the tree looked flat |
| `border-ring` | both | border of the selected block and of the preview's banner |
| `w-12` | both | language label beside a text has a fixed width, so inputs line up; Theme: width of the colour box |
| `pt-2` | client | the language label stands level with its input |
| `mt-3` | both | Pages: space above the page settings |
| `mb-1` | client | Roles and role picker: space under the heading of the group |
| `pt-1`, `pe-0.5` | both | role picker: space in the popup and in the chips |
| `gap-x-3` | both | Data, a field: space between "Short key" and its value; before, they touched in client |
| `grid-cols-[auto_1fr]`, `gap-y-1` | admin | the same: name and value on one line; before, on two |
| `md:grid-cols-2` | admin | Roles: the four rules of a record type in two columns; before, one |
| `max-w-3xl` | admin | Theme: the section is no wider than 48rem |
| `max-w-40` | both | Theme: the box for a colour code is short; before, full width |
| `w-48` | both | events of a block: the name of a parameter has a fixed width. Looked at in admin only |
| `pe-3` | both | Data: space between the columns of the field table |
| `ps-5` | client | notes in "Copy this role's app" and the list of draft issues are indented. The notes were looked at in admin, which already had the class; the issues were not looked at |
| `max-w-48`, `object-contain`, `size-12` | both | Theme: size of an uploaded logo and icon. Not looked at: the seed has neither |
| `min-h-20` | both | height of the JSON box for a setting without a form. Not looked at |
| `w-40` | client | width of the key of a choice option. Looked at in admin only, which already had the class. On the operand select it has no effect, see "Left as it is" |
| `w-32` | client | none, see "Left as it is" |
| `w-24` | client | currency box of a money value. Looked at in admin only, which already had the class |
| `sm:max-w-xl` | admin | preview: a drawer is 36rem wide; before, it covered the whole screen |
| `m-auto`, `h-dvh`, `max-h-none`, `max-w-none`, `content-start`, `translate-x-0`, `translate-y-0`, `rtl:translate-x-0`, `sm:h-fit`, `sm:max-h-[85vh]`, `sm:max-w-2xl`, `sm:rounded-lg` | admin | preview: a window stands in the middle, 42rem wide; before, it covered the whole screen |
| `max-sm:px-[max(1.5rem,env(safe-area-inset-left,0px),env(safe-area-inset-right,0px))]`, `max-sm:pt-[max(1.5rem,env(safe-area-inset-top,0px))]`, `max-sm:pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]`, `max-sm:[&>[data-slot=dialog-close]]:end-[max(1rem,env(safe-area-inset-left,0px),env(safe-area-inset-right,0px))]`, `max-sm:[&>[data-slot=dialog-close]]:top-[max(1rem,env(safe-area-inset-top,0px))]` | admin | the same window on a phone keeps clear of the notch. Not looked at with a notch in admin; client had these classes already |

## Pictures

`autobuild/reports/TUI01S05b/`, 12 PNG. Each shows before and after at 1280 px, then before and after at 768 px; `-ltr` and `-rtl` (test language `ar-XB`). Client: `client-data`, `client-roles`, `client-pages`, `client-navigation`. Admin: `admin-preview-drawer`, `admin-preview-window`. Long pages are cut at the bottom. The theme, the options of a choice field, the role copy and the events of a block were looked at as well, without a picture here.

## Repaired in the builder (class names only)

- `md:` became `lg:` on the two columns of Pages, Data and Roles. At 768 px with the menu open the work had 208 px, and the field table ran 93 px out of the page (126 px with a field open). At 768 px the sections are now stacked as before; at 1024 px, left to right, nothing runs out.
- `pe-3` on the cells of the field table: in the narrower column "Website" and `website` touched when a field was open.
- `list-disc` on the two lists with `ps-5`: they became indented without a mark.

## Left as it is

- `w-32` and `w-40` on the selects of `OperandEditor`, and `w-auto` on the field selects of Roles, are built but overruled: `selectClass` in `packages/builder/src/forms/parts.tsx` also holds `w-full`, which wins. In a parameter of an event the box for the value is therefore 18 px wide, before and after this step. The repair needs the two rows to wrap as well, which is a layout change; it is worth a step of its own.
- The row of section buttons runs out of the page at 768 px with the long words of the test language, and at 390 px in English too. The versions table is wider than its section at 768 px. Both are the same before and after.
- The development server compiles the stylesheet once: a class new to the app shows after a restart. This was so before.

## Deviations

- The shared part of the two tests is in `tools/test/style-sources.ts`, outside "Owns", because both apps use it.
- Rule 14: nothing was searched. The step moves the plugin that exists, and the official Vite plugin is out of scope.

## Skipped

None.
