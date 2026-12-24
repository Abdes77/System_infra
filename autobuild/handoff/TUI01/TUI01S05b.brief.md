# TUI01S05b · The style build reads every package that draws

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

## Outcome

A class used in any package an app draws with takes effect in that app, and a package that is left out turns a test red. The builder's sections look as they were written.

## What is known (measured by the track session on 24 December 2026, by compiling the stylesheet with and without each package)

- `apps/client/tailwind.ts` and `apps/admin/tailwind.ts` are own style plugins, each with a list `sourceDirs`. The `@source` line of `packages/ui/src/styles.css` is read by neither.
- Left out of the client: `packages/builder`, 23 classes (among them `md:grid-cols-[14rem_1fr]`, `ps-5`, `ms-6`, `size-12`, `w-48`, `min-h-20`). 112,275 to 113,627 characters of CSS.
- Left out of admin: `packages/builder`, 20 classes, and `packages/runtime`, 18 classes (windows and drawers: `sm:max-w-2xl`, `max-sm:pt-[max(1.5rem,env(safe-area-inset-top,0px))]`). Whether admin draws with the runtime, through the builder's preview, is yours to find out.
- `blocks`, `blocks-staff`, `ui` and, in the client, `runtime` are read.

## Read

- the two `tailwind.ts`, the `package.json` of both apps, of `packages/builder` and of every package with `className` in its sources
- packages/ui/src/styles.css lines 1 to 20

## Owns

- apps/client/tailwind.ts, apps/admin/tailwind.ts, one shared place for the list and the plugin if that removes the copy, packages/ui/src/styles.css line 11 (removed or made true), their tests
- packages/builder/src/**: only class names, only where a class that takes effect now makes a section worse
- lines at the end of docs/DECISIONS.md

## Build

- One list or rule in one place: the packages an app draws with come from what it depends on (also through another package), not from a second list by hand. If a list by hand is simpler, the test below keeps it true.
- A test fails when a package that draws and that the app reaches is not read. See it fail for `builder` before the repair. It must not depend on a full build of the app.
- Look at every place where the classes take effect now: the builder's data and roles sections first, then the others that use the classes above. Pictures before and after at 1280 and 768 px, left to right and right to left, in the report's folder `autobuild/reports/TUI01S05b/` (PNG, at most 12). What looks worse is repaired; what you leave is said.

## Done when

- `pnpm verify` exits 0 (report line `Verify: exit 0`)
- `pnpm test apps/client/test apps/admin/test packages/builder/test packages/ui` passes, with the new test
- `pnpm test:e2e e2e/builder-roles.spec.ts e2e/builder-schema.spec.ts e2e/navigation.spec.ts e2e/a11y/shell.spec.ts` passes
- `pnpm bundle:report` shows a shell of at most 340 kB; the report gives the size before and after
- the report lists every class that takes effect now, by app, and what it changed on the screen

## Out of scope

- New layouts of the builder. The Vite plugin of Tailwind (not among the pinned packages).
