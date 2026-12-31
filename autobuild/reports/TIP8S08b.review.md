# Review of TIP8S08b: One plan for all changes of pins

Reviewed: `git diff 272575601099c446f10987e165327fe311b972fa 212d71e31fbd0d5e1276ecb02b8128e2f0c83d6d`. One problem found and repaired.

## Problems found

1. **A choice could drop a company's patch without the plan showing it (medium, repaired).** When one plan moves an object unchanged from one layer to another (the base is upgraded and no longer has a page, an added module brings the same page), the object is rightly not in the list (10.2), but `compareStacks` still accepted a choice on it. `{ '/title/en': 'template' }` then removed the company's patch while `items` was empty. Clause 10.1 wants `choices` / `invalid_shape` for a key that names no `merged` item. It could not be reached with one layer; `planLayers` made it reachable.
   - Changed: `packages/config/src/diff.ts` refuses such a choice. Without a choice nothing differs: the patch stays and its `base` names the new layer.
   - Test: `patch on a module: a page that only goes to another layer keeps the patch, and no choice drops it` in `packages/config/test/layers/plan.test.ts`. It fails without the repair and passes with it.
   - One line in `docs/DECISIONS.md`, after the others of TIP8S08b.

## For the chain session

- TIP8-F08-3 (not changed, the contract says so): in the same move, a **whole-body override or a tombstone** of the company keeps the `base` of the old layer (10.2 row 4, 10.4), so the plan has `invalid_base` and is refused; only a patch entry is given the new layer. Seen with a probe for both. If a template is ever split into a base and modules under the same object ids, every company with such an entry cannot take the change. The contract needs a clause for it before that.

## Frozen files changed by the step

- `packages/config/test/contract/layers/pins.test.ts`: hands `pinsAfter` to the frozen suite of `pins-cases.ts`; the call for `pinIssues` stays. No case changed.
- `packages/config/test/contract/layers/plan.test.ts`: new; hands `planLayers` to the frozen suite of `plan-cases.ts`, nothing else.

Both have their `CONTRACT` line and their hash. This review changed no frozen file. `pins-cases.ts`, `plan-cases.ts`, `upgrade.test.ts` and all of `packages/server-admin` are unchanged against the start of the step.

## What was checked

- **`compareStacks`** against 10.2 to 10.5 and 10.8, and line by line against the former `planUpgrade`: the rows stand once, kept tags are asked once over both stacks, adopted entries and rebased patches name the layer of the object. `planUpgrade` still gives issues as path and code alone, and its head says what it does not see.
- **`pinsAfter`** against 10.1: order, codes, a template named twice, an `activate` before its `add`.
- **`requires`**: order, all targets at once, one issue per module that names all it lacks.
- **`widened`** against 10.1 and against `covers`, `coversChangedConditions`, `effectivePolicy` and `changedFieldValues`: grants, actions, `export`, conditions, links, a type that is new, hidden and locked fields, calculated fields. I found no way in which a role gives more and is not listed; what cannot be shown is listed.
- **A kept type on a typed table**: a probe with `rt_invoice` under a role with a condition and a tag rule gives `invalid_storage` in words and does not throw.
- **The eight texts**: five differ from the brief's table, by the brief's own rule to use the group's word. `not_pinned` there does say "workspace" and "template".
- **The deviation on `when`** is right: `when` is read from a manifest, and a pack has none (`compose.ts`).
- **The tests** assert whole plans or exact lists; the property counts both plans and refusals. No stub, no secret, no copied file, no industry word outside its place.

## What was run after the change

- `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side: 0, 0, 0. The line in `docs/DECISIONS.md` came after them.
- The gate's vitest command: exit 0, 2414 passed, none failed or skipped. By title: `pins:` 20, `plan:` 26, `one layer:` 1, `whole plan:` 11, `patch on a module:` 4, `has words for every kind of issue of a configuration` 1.
- `node tools/checks/frozen.mjs`, after the line in `docs/DECISIONS.md`: `frozen ok: 61 frozen files match the manifest`.
- The whole `pnpm verify` was not run again, as the brief asks of the reviewer. The builder's run (exit 0) is from before this change.
