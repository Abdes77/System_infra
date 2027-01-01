# TUI02S04aa · The unit lookup: one request for every unit field on screen

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Track TUI02, plan `autobuild/plan.json`, spec `autobuild/SPEC.md`. First read `autobuild/steps/TUI02-DESIGN.md`, at least the sections named under "Read" (look, texts, rights, states, browser tests, how a step ends). Report: `autobuild/reports/TUI02S04aa.md`, with the line `Verify: exit 0` after one full `pnpm verify` whose log the gate reads.

## Outcome

Blocks can ask for the units of the workspace by a hook, once for a whole screen, and nothing about units is kept on a device. The widgets of TUI02S04b stand on it.

## Start from the saved work

This step was built once as TUI02S04a. Its full verify was green; it stopped only because the size check compared with an old reading of main. The check is corrected (docs/DECISIONS.md, "TUI02S04a (rescue)"). Do not build it again:

1. In the root of the repository: `git apply autobuild/failed/TUI02S04a.patch`. It brings back all ten files of code, tests and docs/ARCHITECTURE.md; the lines of docs/DECISIONS.md that begin with "TUI02S04a:" are committed already.
2. Read the diff critically against this brief, as if somebody else had made it, and autobuild/reports/TUI02S04a.md for what was found. Repair and finish what is wrong or missing; keep what is right.
3. Run every check below on the result and write your own report. The old log and the old report prove nothing: the applied files are newer.

The size is near its limit: the saved work measured 321.75 to 321.76 kB, 321.77 are allowed (builds of the same code differ by about 0.01). A repair must not add to the first load; bytes that can go without loss may go.

## Read

- autobuild/steps/TUI02-DESIGN.md (sections 4, 7, 8); docs/design/part-12.md 2.6
- packages/blocks/src/hooks.ts (`PeopleLookup`, `BlockRuntime.people`, `usePeople`, `hasPeople`), src/index.ts
- packages/runtime/src/data/RuntimeDataProvider.tsx lines 90 to 240 and 490 to 600, data/keys.ts, src/device/persist.ts (`shapeOf`); docs/HOWTO.md, "What the device copy stores"
- packages/api-contract/src/contract/org.ts (`unitsList`); apps/client/src/views/settings/organisation.tsx (how it orders and indents the tree)
- packages/runtime/test/data/people.test.tsx (the exemplar of the tests)

## Owns

- packages/blocks/src/hooks.ts and src/index.ts (additive), packages/blocks/src/fields/units.ts (new)
- packages/runtime/src/data/{org-units.ts (new),RuntimeDataProvider.tsx,keys.ts}
- packages/blocks/test/units.test.ts, packages/runtime/test/data/org-units.test.tsx (new); a case in packages/runtime/test/device/persist.test.ts

## Interfaces

- `BlockRuntime.orgUnits?: { useUnits(): UnitsState }` with `UnitsState { status: LoadStatus; units: UnitOption[]; refetch(): void }` and `UnitOption { id; name: Record<string, string>; path: string[]; depth: number; archived: boolean }` in tree order. Absent when the client lacks `org.unitsList` or the workspace lacks `org.units`. Hooks `useUnits()` and `hasUnits()` as for people. No frozen file changes.
- `units.ts` is pure: tree order (siblings by name in the reader's language), depth, path, search over the path without accents or case; a parent that is missing makes a root; a cycle ends.
- Key `['orgUnits', tenantId]`, fresh for 30 s, asked only when a component that uses the hook is drawn, one request for all of them. The device copy does not store it.

## Done when

- `pnpm test packages/blocks/test/units.test.ts packages/blocks/test/contract packages/runtime/test/data packages/runtime/test/device` passes: one call for thirty users of the hook, none without one, another tenant, the feature off, a client without `org`, an error and a new try, 1,000 units, equal names, a cycle, nothing written to the device copy
- `pnpm bundle:report` and `node autobuild/steps/tui02-checks.mjs shell 0.5` pass (0.5 kB over the 321.27 kB of main where the track began)
- `Verify: exit 0` from one full run

## For TUI02S04b

`org.units` can be switched off or on while a page is open. `useUnits()` keeps the lookup its component was first drawn with, so a component drawn without it gets units only when it is drawn anew: the parent asks `hasUnits()` and draws a component of its own for each case. Keep this behaviour, its tests and its sentence in docs/ARCHITECTURE.md; when you change it, say so in the report under `For TUI02S04b:`.

## Out of scope

- Any widget or text on screen (TUI02S04b).

## Working

Run independent suites at the same time in one command where they share no port, database or build output. Keep any measuring script you write near one minute unless a longer run is needed for a reliable reading. Never drop, shorten or skip a test or a check to save time, and never raise a limit. A command over ten minutes runs detached (section 8).
Do not change: any frozen contract file (`packages/*/test/contract`, `docs/contracts`), `packages/ui`, migrations, `tools/checks`, the runners' configurations, the plan and the briefs. Today's shell has no registry yet (TUI01 builds it): each entry and route stays one line marked `TUI01:`.
Reviewer: changed nothing, run only what a doubt needs; changed files, run the tests they touch and one full verify (section 8, "For the reviewer").
