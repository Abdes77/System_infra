STATUS: BLOCKED

# TUI02S04a · The unit lookup: one request for every unit field on screen

The step is built and tested. One "Done when" item cannot pass, whatever this step does: `node autobuild/steps/tui02-checks.mjs shell 0.5` compares with a reading of main that is older than the main this track started from.

Verify: exit 0
Verify seconds: 1910

## What blocks

- The check allows 0.5 kB over `K6.value.shellKb` of `autobuild/kpi.json` at the merge base (`84d043c3e`), which is 319.73 kB: at most 320.23 kB.
- That reading was committed in `491485be2`. The merge base has later code of the browser packages, and its first load is larger. Measured with `pnpm bundle:report` on this machine:

| Code | First load |
| --- | --- |
| `491485be2`, the commit of the reading | 319.73 kB (the reading is reproduced) |
| `84d043c3e`, the merge base, without this track | 321.26 kB |
| HEAD `82f69065b`, without this step | 321.26 kB |
| HEAD with this step | 321.75 kB |

- So the code without this step already fails the check by 1.03 kB. This step adds 0.49 kB, inside its 0.5 kB.
- What is needed, from the owner of these files (a builder may not edit them): either `tui02-checks.mjs shell` compares with 321.26 kB, the measured first load of the merge base, or main gets a new K6 reading and is merged into the track. The check reads `kpi.json` from the merge base, so a new reading on this branch alone changes nothing.
- The same comparison stands in TUI02S04b (`shell 1`) and TUI02S08b (`shell 1.5`), and the track's 3 kB limit starts from the same number.
- Not done: taking 1.52 kB out of other parts of the first load to fit the old number. That is not this step's work.

## Built

- `packages/blocks/src/hooks.ts`: `UnitOption`, `UnitsState`, `UnitsLookup`, `BlockRuntime.orgUnits`, `useUnits()`, `hasUnits()`.
- `packages/blocks/src/fields/units.ts`: `unitOptions` (tree order, depth, path) and `searchUnits`, pure; exported from `src/index.ts`.
- `packages/runtime/src/data/org-units.ts`, `keys.ts` (`orgUnitsKey`), `RuntimeDataProvider.tsx` (`RuntimeApi.org`, the lookup with feature and client).
- Tests: `packages/blocks/test/units.test.ts` (12), `packages/runtime/test/data/org-units.test.tsx` (12), one case in `packages/runtime/test/device/persist.test.ts`.
- `docs/ARCHITECTURE.md`, "Org units in blocks (track TUI02)"; five lines in `docs/DECISIONS.md`.

## Done when

1. Holds. `pnpm test packages/blocks/test/units.test.ts packages/blocks/test/contract packages/runtime/test/data packages/runtime/test/device`: `Test Files 25 passed (25)`, `Tests 296 passed (296)`.
   - One call for thirty users of the hook, none without one, another tenant, the feature off, a client without `org`, an error and a new try, 1,000 units, equal names, a cycle: `org-units.test.tsx`; the last three also in `units.test.ts`.
   - Nothing written to the device copy: `persist.test.ts`, "the units of the workspace are never written, whatever else is".
2. Does not hold. `pnpm bundle:report`: 321.75 kB (its own target of 350 kB is met). `node autobuild/steps/tui02-checks.mjs shell 0.5`: `shell 321.75 kB, at most 320.23 (main 319.73 + 0.5)`, `the first load is too large`. See "What blocks".
3. Holds. One full `pnpm verify`, log `.tmp/TUI02S04a-verify.log`: `verify: ok in 1909.3 s`, `exit 0 in 1910 s`, `Test Files 1807 passed | 27 skipped (1834)`, `Tests 74042 passed | 50 skipped (74092)`. No code changed after it.

## For TUI02S04b

- The feature `org.units` can be switched off or on while a page is open. A plain conditional hook call broke a field that has a hook of its own (seen by putting it back for one run: two tests failed, one with React's "calling Hooks conditionally"). `useUnits()` now keeps the lookup a component was first drawn with. A component drawn without the lookup gets units only when it is drawn anew, so the parent should ask `hasUnits()` and draw a component of its own for each case.
- `path` holds the names from the top down to the unit's own. `status` is `error` only while there are no units to show.

Deviations: none in the interfaces. Choices the brief left open (no polling, a failed re-read keeps the units, a cycle is listed and not dropped, equal names ordered by id, what `path` holds) are in `docs/DECISIONS.md`.

Existing code: no search outside (platform code). Reused: `text` of `@erp/i18n`, `Intl.Collator`, TanStack Query. The accent folding repeats the few lines of `packages/server/src/notifications/people.ts`, which browser code may not import.

Skipped: none.

Review items: the stale K6 reading of main in `autobuild/kpi.json` (see "What blocks").
