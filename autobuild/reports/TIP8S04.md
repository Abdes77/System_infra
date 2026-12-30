STATUS: DONE

# TIP8S04: Composing, and composeStack for other tracks

Built: `packages/config/src/compose.ts` (`composeLayers`, exported by `@erp/config`), `packages/config/src/server/testing.ts` (`composeStack`, entry `@erp/config/testing`), two refusals in `packages/config/src/module-file.ts`, `packages/config/test/contract/layers/compose.test.ts`, `packages/config/test/layers/{compose,modules,testing}.test.ts`, eight lines and one record line in `docs/DECISIONS.md`, `tools/contract-frozen.json` (written by `pnpm contract:record`).

Verify: exit 0
Verify time: 3905.5 s

One whole run was needed. It ended with `Test Files 3599 passed | 41 skipped`, `Tests 162379 passed | 89 skipped`, `verify: ok in 3905.5 s`, `TIP8S04 verify exit 0` (`.tmp/tip8s04-verify.log`). Nothing outside `autobuild/` and `docs/` was changed after it.

## Done when

1. **The frozen compose suite passes, unchanged, through `compose.test.ts`.** The gate's command (`pnpm exec vitest run packages/config/` with its label count) printed `2227 tests passed, every label counted`: `compose:` 24, `property:` 4, `same object:` 3, `base when:` 4, `faults:` 3, `composeStack:` 9, `pair:` 3 or more of each. `node tools/checks/frozen.mjs`: `frozen ok: 59 frozen files match the manifest`.
2. **`composeStack(['alpha', 'beta'], samplePack(), { folders, refs: sampleRefs })` is sound**: test `composeStack: with a pack its words, classes and fields` (`stackIssues` answers `[]`; layers `crm`, `alpha`, `beta`, `sample`). From another package, run in `packages/server-admin`: `pnpm exec tsx -e "import('@erp/config/testing')..."` printed `[ 'crm 165', 'alpha 12', 'beta 20', 'sample 4' ]` (layer and number of objects).
3. **`Bundle:` and `For other tracks:`** are below.
4. **One record line** for `packages/config/test/contract/layers/compose.test.ts` stands at the end of `docs/DECISIONS.md`, clause 3.7.
5. **`pnpm verify` exits 0**, as above. Before it, `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side: 0, 0, 0.

Also run by hand, not part of the verify: `tsc` over `packages/config/test/layers` and `test/contract/layers`, no error.

Bundle: `resolveConfig` alone from `src/index.ts` 706,387 bytes (esbuild, bundled, tree shaking, minified, not compressed), with no `composeLayers`, no `parseModule` and 0 bytes of `@erp/industry-packs` in it. `resolveConfig` with `composeLayers` 720,354 bytes, of which `compose.ts` is 3,740 and the words 8,331.

For other tracks: in a test,

    import { composeStack } from '@erp/config/testing';
    const stack = composeStack(['unit', 'work'], 'boats'); // or a pack object, or nothing

- It reads `templates/crm`, `templates/modules/<key>` and, for a key, `packages/industry-packs/packs/<key>.json`. It answers a sound `ConfigStack` with an empty tenant document. The order of the list does not matter. Name every module another one requires.
- It throws one `StackError` with all faults in `faults` and in its message, each with the kind and key of the object when the stack is unsound.
- The documents in the answer are frozen: use `structuredClone` before changing one.
- No module lies in `templates/modules` yet, so `unit` and `work` above are names to come. Until then use the samples: `{ folders: [<packages/config/fixtures/modules>], refs: sampleRefs }`, with `sampleRefs` as in `packages/config/test/layers/support.ts`. The refs are for samples only.
- A new module or pack is tested by `packages/config/test/layers/modules.test.ts` without a new line there.
- Code under `src` of a browser package may not import it (`browser-server-subpath`); tests may.

Rule 14: nothing generic, no search. Reused: `wordsFor`, `resolveWords`, `packObjects`, `checkPack`, `MODULE_RANKS`, `parseConfigDoc`, `keepParsed`, `stackIssues`, `parseModule`, `parseBaseManifest`, `newId`, `TENANT_TABLES`, `FEATURE_KEYS`.

Deviations:
- The brief says the folder of packs is not in this tree. It is here now, with three packs, so `modules.test.ts` runs the samples with each of them too; all are sound. `PACKS` and `shippedPacks` are not imported, as the brief asks.
- In `modules.test.ts` the samples are paired among themselves only, never with a real module: both use the neutral types `unit` and `work_order`.
- A text of a language map that passes 200 characters with the pack's word in it gets the neutral word, and `onFault` is told. The brief names no cause for "cannot be made"; this one would otherwise make a document `parseConfigDoc` refuses. The `catch` for a throwing word function has no test, because no input was found that makes it throw.
- Words are put in before the options, not after. The document is the same, and what a pack put in is never looked at again.
- `module-file.ts` also exports `own`, `nodesIn`, `isLanguageMap` and `languageMapsOf` to `compose.ts` (not from the package), so judging and composing share one list of places.
- `composeStack` has no option for another root. The case "a root that holds both a base and `modules`" is shown on `baseFolder(root, name?)`, which it uses.
- A base is read once per process: reading it was about half the time of a stack in a profile. The time after this change was not measured.
- `@types/node` was not needed as a new dependency.
- Difference from `docs/design/part-48.md`: 4.2 names `ConfigLayer[]` as the answer; the brief's `ComposedLayer[]` is built, which is a `ConfigLayer` with more members.

Skipped: none.

For the chain session:
- TIP8-F04-1: `docs/contracts/configuration.md` 3.7 does not mention the neutral word for a text that gets too long, though it says a composed document always opens. One sentence there would settle it; the file is protected in this step.
- TIP8-F04-2: `composeStack` gives every file layer version 1 and does not compare the least versions in `requires`. The check of least versions belongs to the plan (TIP8S08) and to publishing (TIP8S14).
- TIP8-F04-3: `onFault` is not guarded: if the function a caller hands over throws, `composeLayers` throws. TIP8S05 should pass one that does not.
