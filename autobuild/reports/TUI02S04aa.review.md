No changes needed.

# TUI02S04aa · review

I read the whole diff against the brief and changed no file. No full `pnpm verify` was run by the reviewer (design file, section 8).

## Checked

- **Tree order and search** (`packages/blocks/src/fields/units.ts`): siblings by name in the reader's language, equal names by id, a missing parent makes a root, a cycle ends, no unit is lost. Search ignores accents and case on both sides.
- **One request**: one key per tenant, 30 s fresh, no polling, `skipToken` without the feature or the client. A new try by thirty fields is one call. A failed re-read keeps the units on screen.
- **Tenant boundary**: the tenant id is in the key and no placeholder data is used, so units of another tenant are never shown. A change of user, tenant or permissions clears the key with the rest of the client (`clearClient`).
- **Rights**: `org.unitsList` has the feature `org.units` and answers any member; the lookup needs the same feature. No new procedure.
- **Device copy**: `shapeOf` in `persist.ts` takes only `me`, `config` and five-part `records` keys, so `orgUnits` is never written. The new test looks at the stored rows as well as the keys.
- **Feature switched while a page is open**: `useUnits()` calls the same hooks on every render in both directions. The behaviour, its tests and the sentence in `docs/ARCHITECTURE.md` are there for TUI02S04b.
- **Tests**: every case named under "Done when" has a test with real assertions; none was weakened. The changed `persist.test.ts` only gains a case.
- **Scope**: no widget, no text on screen, no frozen contract file changed, no copied file, no stub.

## Run by the reviewer

- `pnpm vitest run packages/blocks/test/units.test.ts packages/runtime/test/data/org-units.test.tsx packages/runtime/test/device/persist.test.ts`: 3 files, 48 tests passed.
- Read, not run again: the builder's `.tmp/TUI02S04aa-verify.log` ends with `exit 0 in 2066 s`. The bundle size and the shell check are the builder's readings.

## Notes, nothing to do in this step

- Low: a unit that hangs below a cycle without being part of it is listed at the top when its name sorts before the names in the cycle, although its parent is in the list. It is still listed once with its name. The server refuses a move that makes a cycle (`packages/permissions/src/server/org.ts`), so stored data should not reach this case.
- The first load is 0.01 kB under this step's limit (321.76 of 321.77 kB, the builder's reading). TUI02S04b has its own allowance.
