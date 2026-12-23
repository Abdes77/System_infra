# TUI02S04a · The unit lookup: one request for every unit field on screen

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Track TUI02, plan `autobuild/plan.json`, spec `autobuild/SPEC.md`. First read `autobuild/steps/TUI02-DESIGN.md`, at least the sections named under "Read" (look, texts, rights, states, browser tests, how a step ends). Report: `autobuild/reports/TUI02S04a.md`, with the line `Verify: exit 0` after one full `pnpm verify` whose log the gate reads.

## Outcome

Blocks can ask for the units of the workspace by a hook, once for a whole screen, and nothing about units is kept on a device. The widgets of TUI02S04b stand on it.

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
- `pnpm bundle:report` and `node autobuild/steps/tui02-checks.mjs shell 0.5` pass (0.5 kB over main's reading)
- `Verify: exit 0` from one full run

## Out of scope

- Any widget or text on screen (TUI02S04b).

## Working

Run independent suites at the same time in one command where they share no port, database or build output. Keep any measuring script you write near one minute unless a longer run is needed for a reliable reading. Never drop, shorten or skip a test or a check to save time, and never raise a limit. A command over ten minutes runs detached (section 8).
Do not change: any frozen contract file (`packages/*/test/contract`, `docs/contracts`), `packages/ui`, migrations, `tools/checks`, the runners' configurations, the plan and the briefs. Today's shell has no registry yet (TUI01 builds it): each entry and route stays one line marked `TUI01:`.
Reviewer: changed nothing, run only what a doubt needs; changed files, run the tests they touch and one full verify (section 8, "For the reviewer").
