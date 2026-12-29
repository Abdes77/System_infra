// The one file that imports every pack applier module, one line each, in the order they run.
// `packs/index.ts` imports it, so every process that answers a pack status or applies a pack knows
// the same list. An applier module calls `definePackApplier` of `./apply.ts` at load and never
// imports `./index.ts`. Part 15 has `tax` (T15K); part 18 has `chart` (T18L).
import './tax.ts';
import '../ledger/chart-applier.ts';
