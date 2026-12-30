STATUS: DONE

# TIP1S07 · Objects of a pack

`packages/industry-packs/src/objects.ts` holds `packObjects` and `publicUnitFields`. `test/objects.test.ts` holds their tests. `src/index.ts` has the one export line, and `docs/DECISIONS.md` has four TIP1S07 lines.

## Done when

- `objects.test.ts` passes, nothing skipped. The brief's vitest command over `packages/industry-packs/` printed `748 tests passed, every label counted`. Counted in its JSON report: `objects:` 12, `opens:` 3, `public:` 5, `random objects:` 1.
- `src/index.ts` exports both functions; the browser bundle builds. The brief's `esbuild --platform=browser` check and the export check both exit 0. `objects.ts` imports only `./condition.ts`, `./lists.ts` and types from `./types.ts`, so the bundle holds nothing of `@erp/config`.
- The lines `For TIP8:` and `For TIP12:` are below.
- `pnpm verify` exits 0, run in the background to its end. The log ends `TIP1S07 verify exit 0`; `Test Files 2655 passed | 34 skipped (2689)`, `Tests 115177 passed | 63 skipped (115240)`. The skips are not in this package.

Verify: exit 0
Verify time: 3433 s

The other checks of the step (`typecheck`, `lint`, `check`, the grep over `src`) exit 0.

For TIP8:
- `rev` is always 1. Whoever publishes a layer must raise it for a changed object (contract 6.6).
- A field is left out when no given module has its type, or the first given module that has it does not name it in `extensible`.
- `extensible` is used in the object form, and `class` there is the **key** of the type's field that holds the class.
- The options of the field `class` must hold the retired classes too. Otherwise a `showWhen` that names one is refused with `invalid_formula` from `stackIssues` (inside, `unknown_option` of `packages/formula/src/check/resolve.ts`). The test `opens: a document and a stack of two layers` shows this.
- Publishing must run `stackIssues`: more than 100 fields with `showWhen` on one type are refused only there (`too_many_formulas`). The type's own formulas count towards the same 100. `packObjects` counts none and leaves none out.

For TIP12:
- In the layer a retired field or option looks like a live one. Whoever shows a unit has to ask the pack.

Deviations:
- `docs/design/part-48.md` D8 writes `packObjects(pack)` and its appendix answers `ConfigObject[]`. The brief holds: `packObjects(pack, modules)` answers `PackObject[]`, and a typed line in the test shows that it is a `ConfigObject[]` without a cast.
- Choices no brief settled are the four lines in `docs/DECISIONS.md`: which retired fields `publicUnitFields` takes away, a class that lists a field twice, when the `TypeError` for a bad class field is thrown, and `extensible` read by own members only.

Skipped: nothing.

Rule 14: nothing generic, no search.
