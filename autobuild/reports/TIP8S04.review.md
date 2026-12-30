# TIP8S04: review

Two small faults found and repaired, each with a test that fails without the repair.

## Found and changed

1. **Low, correctness: the description of a workflow was measured with 200 characters.** `composeLayers` took `TEXT_MAX` (200) for every language map, but a workflow's `description` may have 1000 (`packages/workflow/src/limits.ts`). For a longer one the pack's word and then the neutral one were both "too long", so the placeholder `$t(words:...)` stayed in the text and `onFault` was told of a fault there was not. Contract 3.7 puts the word in, and `parseConfigDoc` opens the result. Publishing refuses such a text above 200 today (contract 9.4), so no published module could show it.
   Changed: `packages/config/src/compose.ts` (`DESCRIPTION_MAX`), a test in `packages/config/test/layers/compose.test.ts` (1000 characters fit, 1001 get the neutral word), one line in `docs/DECISIONS.md`.
2. **Low, error handling: a `module.json` that holds `null` made `composeStack` throw a bare `TypeError`** instead of its `StackError` with the fault `file invalid_shape`.
   Changed: `packages/config/src/server/testing.ts` (`requires` is read with `own`), a test in `packages/config/test/layers/testing.test.ts`.

## Left as it is

- `onFault` is not guarded: a function that throws makes `composeLayers` throw. The builder names it for TIP8S05 (TIP8-F04-3).
- No check refuses an import of `@erp/config/testing` in product code of server packages, as there is for `@erp/egress/testing`. Browser packages are refused by `browser-server-subpath`. The brief does not ask for one; a line for TIP8S14 (checks over files).

## Checked

- `compose.ts` against contract 3.7, step by step: modules and types that are there, `when` of objects, nodes and single rules, the root that stays, empty slots, order of the packs, classes and states, words by language, objects handed on as the same. Putting the words in before the options gives the same document.
- The claim that a neutral form is never longer than its placeholder: true for all 300 of word, form and language (`en`, `sv`, and `de` by way of English).
- The two refusals in `module-file.ts` (TIP8-F03-2, TIP8-F03-3), in a module and in a base.
- `composeStack`: base, order, missing and unknown modules, refs member by member, packs by key and as an object, freezing (the caller's pack is not frozen).
- `Bundle:` measured again with esbuild: `resolveConfig` alone 706,375 bytes without `compose.ts` or the words; with `composeLayers` 720,325 bytes. The report's sizes hold but for a few bytes of the entry file used. Measured before the repairs above.
- `import('@erp/config/testing')` from `packages/server-admin` works.
- No copied file and no new dependency; `THIRD_PARTY.md` needs no row.

## Run after the changes

- `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side: 0, 0, 0.
- The gate's test command over `packages/config/`: 2229 tests passed, every label counted.
- `node tools/checks/frozen.mjs`: 59 frozen files match the manifest.
- `tsc` over `packages/config/test/layers` and `test/contract/layers`: no error.
- No whole `pnpm verify`, as the brief says. The builder's whole run was before these repairs.

## Frozen files changed by the step

- `packages/config/test/contract/layers/compose.test.ts` (new; hands `composeLayers` to the frozen suite and nothing else; its record line stands in `docs/DECISIONS.md`). Reviewed, right. The review changed no frozen file and no path under `protect`.
