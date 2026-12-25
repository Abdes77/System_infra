# TIP1S07 · Review

No changes needed.

Read: the brief, the whole diff, the surrounding `types.ts`, `lists.ts`, `condition.ts`, `check/rules.ts`, `check/shape.ts`, `testing.ts`, and the platform's `fieldBodySchema` and `entryHeadSchema`.

Checked:

- **Body and head of an object.** Only the members the brief lists. No `required`, `column`, `unique`, `computed`, `defaultValue`, `targetTypeId` or `tags`. `group`, `unitOf`, `retired` and `scan` are left out. `rev` is 1 and the comment says who raises it.
- **Which type a field goes to.** The first module given that has the type counts, also when it does not open it, as in `judgeModules`. Lookups by a given key go through a `Map` or `Object.hasOwn`.
- **Index.** First 10 of a type by `order`, then id, retired ones counted, over the pack's own list, which is not reordered.
- **Condition.** All classes that list the field, retired ones too, in the order of the pack; none without a class field or without a listing class. Field keys are unique in a pack that `checkPack` accepts, so matching a class's list by key alone is right.
- **`publicUnitFields`.** An own frozen list without the retired fields; empty for an unknown class and for `unit: null`; retired classes answer.
- **Frozen, nothing shared, input unchanged.** Name, options and labels are copied before they are frozen.
- **Tests.** They assert literal answers, use the real `parseConfigDoc`, `stackIssues` and `parseFormula`, and the typed line has no cast. Nothing is mocked or skipped.
- **Probe at larger sizes** (a temporary test, removed): 200 classes with short keys and 90 classes with 40-character keys, a choice with 500 options, a 40-character field key, a negative and a very large `order`. `parseConfigDoc` accepted the document and `stackIssues` gave no issue.
- **Scope.** Only paths the step owns changed, besides its report and the orchestrator's state. No frozen contract file changed, no file was copied, so `THIRD_PARTY.md` needs no row.

Every check of the step in `autobuild/plan.json` was run again and exits 0 (748 tests of the package pass). The full `pnpm verify` was not run again, as the brief says; the builder's log ends with `TIP1S07 verify exit 0`.
