// The one file that imports every pack applier module, one line each, in the order they run
// (`import './tax.ts';`). `packs/index.ts` imports it, so every process that answers a pack status
// or applies a pack knows the same list. An applier module calls `definePackApplier` of
// `./apply.ts` at load and never imports `./index.ts`. No applier exists yet: part 15 adds `tax`
// (T15K), part 18 `chart` (T18L).
export {};
