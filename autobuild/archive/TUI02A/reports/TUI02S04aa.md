STATUS: DONE

# TUI02S04aa · The unit lookup: one request for every unit field on screen

Verify: exit 0
Verify seconds: 2066

`autobuild/failed/TUI02S04a.patch` applied cleanly. I read all of it against the brief and found nothing to repair, so the code, the tests and the section in `docs/ARCHITECTURE.md` are the saved work unchanged. Every check below was run again on this result.

## Done when

1. Holds. `pnpm test packages/blocks/test/units.test.ts packages/blocks/test/contract packages/runtime/test/data packages/runtime/test/device`: `Test Files 25 passed (25)`, `Tests 296 passed (296)`.

   | Case | Test |
   | --- | --- |
   | One call for thirty users of the hook | `org-units.test.tsx`, "makes one call for thirty users of the hook, and they share one tree" |
   | None without one | same file, "exists with the feature and org.unitsList, and asks nothing before a component uses it" |
   | Another tenant | same file, "never shows the units of the workspace left while the new one is asked" |
   | The feature off | same file, "is absent when the feature is off", "goes when the feature is switched off while a field is on screen, and comes back" |
   | A client without `org` | same file, "is absent when the client has no org" |
   | An error and a new try | same file, "reports an error, and a new try of every field is one call" |
   | 1,000 units, equal names, a cycle | same file, last case, and `units.test.ts` |
   | Nothing written to the device copy | `persist.test.ts`, "the units of the workspace are never written, whatever else is" |

2. Holds. `pnpm bundle:report`: exit 0, first load 321.76 kB. `node autobuild/steps/tui02-checks.mjs shell 0.5`: exit 0, `shell 321.76 kB, at most 321.77 (main 321.27 + 0.5)`. Measured twice, before and after the full verify, with the same result. `pnpm verify` rebuilds `apps/client/dist` and removes `bundle-report.json`, so `bundle:report` has to run before the shell check.
3. Holds. One full `pnpm verify`, log `.tmp/TUI02S04aa-verify.log`: `verify: ok in 2065.8 s`, `exit 0 in 2066 s`, `Test Files 1807 passed | 27 skipped (1834)`, `Tests 74042 passed | 50 skipped (74092)`. No code changed after it.

## What was reviewed

- Tree order, depth, path, missing parent, cycle and search in `packages/blocks/src/fields/units.ts`: as the brief asks.
- The lookup needs both the feature and `org.unitsList`; one query per tenant, fresh for 30 s, asked only when a component that uses the hook is drawn (`packages/runtime/src/data/org-units.ts`, `keys.ts`, `RuntimeDataProvider.tsx`).
- `shapeOf` names no key `orgUnits`, so the device copy does not store it.
- `searchUnits` has no user yet and is not in the built client; its bytes are added when TUI02S04b uses it.
- The size is 0.01 kB under the limit, and builds of the same code differ by about 0.01. I looked for bytes to remove and found none worth a change of code.

## For TUI02S04b

- Unchanged behaviour: `useUnits()` keeps the lookup its component was first drawn with. The parent asks `hasUnits()` and draws a component of its own for each case.
- `path` ends with the unit's own name. `status` is `error` only while there are no units to show.

Changed tests: none; `units.test.ts` and `org-units.test.tsx` are new, `persist.test.ts` has one more case.

Deviations: none. The choices the brief left open are the lines "TUI02S04a:" in `docs/DECISIONS.md`; no new one was made.

Existing code: no search outside (platform code). Reused: `text` of `@erp/i18n`, `Intl.Collator`, TanStack Query. The accent folding repeats a few lines of `packages/server/src/notifications/people.ts`, which browser code may not import.

Skipped: none.

Review items: none.
